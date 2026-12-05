"use client";

import { useRef, useState, type DragEvent } from "react";
import {
  ArrowRight,
  BookMarked,
  BookOpenCheck,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  Layers3,
  Loader2,
  ScanLine,
  Sparkles,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { ImageLightbox, TextLightbox } from "@/components/Lightbox";
import { InlineMarkdown, Markdown } from "@/components/Markdown";
import { CLOUDBASE_MODE, gradeWithCloudBase } from "@/lib/cloudbase";
import {
  aiHeaders,
  cn,
  compressImage,
  formatDate,
  isImage,
  readApiError,
  uid,
} from "@/lib/client-utils";
import type {
  ApiSettings,
  Diagnosis,
  ExampleBankItem,
  GradeItem,
  HomeworkGrade,
  KnowledgeGraph,
  MistakeRecord,
  TypicalQuestion,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

export function HomeworkView({
  settings,
  activeGraph,
  exampleBank,
  onOpenSettings,
  onCollectExamples,
  onSaveWrongQuestions,
  onSaveTypicalQuestions,
  notify,
}: {
  settings: ApiSettings;
  activeGraph: KnowledgeGraph | null;
  exampleBank: ExampleBankItem[];
  onOpenSettings: () => void;
  onCollectExamples: (items: ExampleBankItem[]) => void;
  onSaveWrongQuestions: (records: MistakeRecord[]) => void;
  onSaveTypicalQuestions: (questions: TypicalQuestion[]) => void;
  notify: Notify;
}) {
  const [image, setImage] = useState("");
  const [imageName, setImageName] = useState("");
  const [cloudImageFile, setCloudImageFile] = useState<File | null>(null);
  const [grade, setGrade] = useState<HomeworkGrade | null>(null);
  const [phase, setPhase] = useState<"idle" | "grading">("idle");
  const [error, setError] = useState("");
  const [collectedCount, setCollectedCount] = useState(0);
  const [typicalSaved, setTypicalSaved] = useState(false);
  const [typicalSelection, setTypicalSelection] = useState<Set<number>>(
    new Set(),
  );
  const [imageLightbox, setImageLightbox] = useState(false);
  const [answerLightbox, setAnswerLightbox] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const loadFile = async (file: File) => {
    if (!isImage(file)) {
      notify("error", "请选择图片", "作业批改支持 JPG、PNG、WebP。");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      notify("error", "图片太大", "请选择 15MB 以内的图片。");
      return;
    }
    try {
      const dataUrl = await compressImage(file, 1700, 0.82);
      setImage(dataUrl);
      setImageName(file.name);
      const blob = await (await fetch(dataUrl)).blob();
      setCloudImageFile(
        new File([blob], `${Date.now()}-homework.jpg`, {
          type: "image/jpeg",
        }),
      );
      setGrade(null);
      setError("");
      setCollectedCount(0);
      setTypicalSaved(false);
      setTypicalSelection(new Set());
    } catch {
      notify("error", "读取图片失败", "请换一张图片重试。");
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const gradeHomework = async () => {
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "AI 批改需要调用视觉模型。");
      onOpenSettings();
      return;
    }
    if (!CLOUDBASE_MODE && !settings.visionModel) {
      notify("warning", "需要视觉模型", "请配置 qwen3-vl-plus 等支持图片的模型。");
      onOpenSettings();
      return;
    }
    if (!image) {
      notify("warning", "先上传作业照片");
      return;
    }

    setPhase("grading");
    setError("");
    setGrade(null);
    setCollectedCount(0);
    setTypicalSaved(false);
    setTypicalSelection(new Set());
    setAnswerLightbox(false);

    try {
      let gradeData: HomeworkGrade;
      if (CLOUDBASE_MODE) {
        if (!cloudImageFile) {
          throw new Error("图片还没有准备好，请重新选择照片。");
        }
        gradeData = await gradeWithCloudBase(
          cloudImageFile,
          activeGraph?.name ?? "",
        );
      } else {
        const response = await fetch("/api/grade", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...aiHeaders(settings),
          },
          body: JSON.stringify({
            image,
            subject: activeGraph?.name ?? "",
          }),
        });
        if (!response.ok) throw new Error(await readApiError(response));
        const payload = (await response.json()) as { data: HomeworkGrade };
        gradeData = payload.data;
      }
      setGrade(gradeData);
      setTypicalSelection(
        new Set(gradeData.items.map((item, index) => (item.question ? index : -1)).filter((index) => index >= 0)),
      );

      const correctItems = gradeData.items.filter((item) => item.correct);
      if (correctItems.length > 0) {
        const bankItems: ExampleBankItem[] = correctItems.map((item) => ({
          id: uid("bank"),
          graphId: activeGraph?.id ?? "",
          question: item.question,
          answer: item.correctAnswer,
          nodeName: item.knowledgePoint,
          source: "homework",
          createdAt: new Date().toISOString(),
        }));
        onCollectExamples(bankItems);
        setCollectedCount(bankItems.length);
      }

      const wrongItems = gradeData.items.filter((item) => !item.correct);
      if (wrongItems.length > 0) {
        const createdAt = new Date().toISOString();
        const wrongRecords: MistakeRecord[] = wrongItems.map((item) => {
          const diagnosis: Diagnosis = {
            summary:
              item.comment ||
              gradeData.summary ||
              "作业中的这道题没有完全做对。",
            errorType: "作业错误",
            whereStuck: item.comment,
            steps: [
              {
                step: `第 ${item.number || "?"} 题`,
                status: "wrong",
                comment: item.comment || "作答与标准答案不一致。",
              },
            ],
            annotations: [],
            correctSolution: item.correctAnswer
              ? [item.correctAnswer]
              : [],
            advice: gradeData.advice,
          };

          return {
            id: uid("mistake"),
            createdAt,
            image,
            question:
              item.question || `作业第 ${item.number || "?"} 题`,
            standardAnswer: item.correctAnswer,
            diagnosis,
            knowledgePoint: item.knowledgePoint,
            difficulty: "作业批改",
            question_type: "wrong",
          };
        });
        onSaveWrongQuestions(wrongRecords);
      }

      notify(
        "success",
        gradeData.fullyCorrect
          ? "作业完全正确"
          : "作业批改完成",
        gradeData.fullyCorrect
          ? "已自动将正确题目归入例题库，可在下方选择加入典型题库。"
          : correctItems.length > 0
            ? `已归档 ${correctItems.length} 道正确题，${wrongItems.length} 道错题已存入错题本；可在下方选择题目加入典型题库。`
            : `${wrongItems.length} 道错题已存入错题本；可在下方选择题目加入典型题库。`,
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "批改失败，请重试。";
      setError(message);
      notify("error", "批改失败", message);
    } finally {
      setPhase("idle");
    }
  };

  const wrongItems = grade?.items.filter((item) => !item.correct) ?? [];
  const recentBank = exampleBank
    .filter((item) => item.source === "homework")
    .slice(0, 4);

  const gradeMarkdown = grade
    ? [
        "### 批改摘要",
        grade.summary,
        "",
        `**得分：${grade.score} / 100** · 正确 ${grade.correctCount} 题 · 错误 ${grade.wrongCount} 题`,
        "",
        "### 逐题解析",
        ...grade.items.flatMap((item) => [
          `#### 第 ${item.number || "?"} 题 · ${item.correct ? "✅ 正确" : "❌ 错误"}`,
          `**题目：** ${item.question}`,
          "",
          `**学生答案：** ${item.studentAnswer || "未识别"}`,
          "",
          `**正确答案：** ${item.correctAnswer}`,
          "",
          item.comment ? `**批注：** ${item.comment}` : "",
          "",
        ]),
        grade.advice ? `### 建议\n\n${grade.advice}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const saveTypical = () => {
    if (!grade) return;
    const selected = grade.items
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => typicalSelection.has(index) && item.question);
    if (selected.length === 0) {
      notify("warning", "还没有选择题目", "请勾选要加入典型题库的题目。");
      return;
    }
    const createdAt = new Date().toISOString();
    const questions: TypicalQuestion[] = selected.map(({ item }) => ({
      id: uid("typical"),
      question_type: "typical",
      createdAt,
      image,
      question: item.question,
      // 只保留题目，答案和解析在查看时按需生成
      answer: "",
      explanation: "",
      knowledgePoint: item.knowledgePoint,
      subject: activeGraph?.name ?? "",
      source: "homework",
    }));
    onSaveTypicalQuestions(questions);
    setTypicalSaved(true);
  };

  const toggleTypical = (index: number) => {
    setTypicalSelection((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
    if (typicalSaved) setTypicalSaved(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-10 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Homework Grading
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            上传作业，AI 自动批改并沉淀例题。
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
            上传作业后会自动识别每一道题；无论对错，全部题目都会录入典型题库，只保留题目，答案在查看时由 AI 生成。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip">
            <Layers3 className="h-3 w-3" />
            {activeGraph?.name ?? "未选择图谱"}
          </span>
          <span className="chip-green">
            <BookOpenCheck className="h-3 w-3" />
            例题库 {exampleBank.length} 题
          </span>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
        <section className="card flex min-h-[700px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <h2 className="section-title">作业照片</h2>
              <p className="mt-0.5 text-[10px] text-gray-400">
                一张照片可包含多道题
              </p>
            </div>
            {image && (
              <button
                type="button"
                onClick={() => {
                  setImage("");
                  setImageName("");
                  setCloudImageFile(null);
                  setGrade(null);
                  setError("");
                  setCollectedCount(0);
                  setTypicalSaved(false);
                  setTypicalSelection(new Set());
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-gray-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <X className="h-3 w-3" />
                清空
              </button>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-3.5 p-4">
            {!image ? (
              <div
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={cn(
                  "relative flex min-h-[300px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition",
                  dragActive
                    ? "border-brand-400 bg-brand-50/70"
                    : "border-gray-200 bg-gray-50/50",
                )}
              >
                <div className="dot-paper pointer-events-none absolute inset-0 opacity-30" />
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
                  <ClipboardCheck className="h-6 w-6" />
                </div>
                <p className="relative mt-4 text-sm font-semibold text-gray-800">
                  拍下整页作业
                </p>
                <p className="relative mt-1 max-w-xs text-[10px] leading-relaxed text-gray-500">
                  保持画面平整、字迹清晰。AI 会逐题识别作答并判断对错。
                </p>
                <div className="relative mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="btn-primary px-4 py-2 text-xs"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    拍照
                  </button>
                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    从相册选择
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="relative cursor-zoom-in overflow-hidden rounded-2xl border border-gray-200 bg-gray-100"
                onClick={() => setImageLightbox(true)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setImageLightbox(true);
                  }
                }}
                title="点击全屏放大"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image}
                  alt="作业照片"
                  className="max-h-[400px] w-full object-contain"
                />
                <div className="absolute left-2 top-2 max-w-[70%] truncate rounded-lg bg-white/90 px-2 py-1 text-[9px] font-medium text-gray-600 shadow-sm backdrop-blur">
                  {imageName || "作业照片"}
                </div>
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-gray-900/65 px-2 py-1 text-[9px] text-white backdrop-blur">
                  <ZoomIn className="h-2.5 w-2.5" />
                  点击放大
                </span>
              </div>
            )}

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void loadFile(file);
                event.target.value = "";
              }}
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/bmp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void loadFile(file);
                event.target.value = "";
              }}
            />

            {phase === "grading" && (
              <div className="rounded-xl border border-brand-100 bg-brand-50/70 p-3">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                  <p className="text-[11px] font-medium text-brand-800">
                    正在逐题识别、判断对错并整理正确答案…
                  </p>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-100">
                  <div className="h-full w-1/2 animate-shimmer rounded-full bg-gradient-to-r from-brand-300 via-brand-500 to-brand-300 bg-[length:400px_100%]" />
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[10px] leading-relaxed text-rose-700">
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {error}
              </div>
            )}

            <div className="mt-auto">
              <button
                type="button"
                onClick={() => void gradeHomework()}
                disabled={!image || phase === "grading"}
                className="btn-primary w-full py-3"
              >
                {phase === "grading" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    AI 正在批改
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    开始 AI 批改
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              <p className="mt-2 text-center text-[9px] text-gray-400">
                正确题目自动归入例题库 · 错误题目留待复习
              </p>
            </div>
          </div>
        </section>

        <section className="card flex min-h-[700px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="section-title">批改结果</h2>
                {grade && (
                  <span className="chip-green">
                    <CheckCircle2 className="h-3 w-3" />
                    {grade.correctCount} 对 / {grade.wrongCount} 错
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-gray-400">
                {grade ? "逐题对照，自动沉淀正确题目" : "AI 会判断每一道题的对错"}
              </p>
            </div>
          </div>

          {!grade && phase !== "grading" ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-300 shadow-card">
                <ScanLine className="h-8 w-8" />
                <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white">
                  <Check className="h-3 w-3" />
                </span>
              </div>
              <h3 className="mt-5 text-base font-semibold text-gray-800">
                等待作业照片
              </h3>
              <p className="mt-1.5 max-w-sm text-[11px] leading-relaxed text-gray-500">
                上传后，AI 会读取每道题的题目、你的答案，判断对错并给出正确解法。
              </p>
            </div>
          ) : phase === "grading" && !grade ? (
            <div className="flex flex-1 flex-col items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
              <p className="mt-4 text-sm font-semibold text-gray-800">
                正在批改作业…
              </p>
              <p className="mt-1 text-[10px] text-gray-400">
                通常需要 10～40 秒，取决于题目数量
              </p>
            </div>
          ) : grade ? (
            <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="p-4">
                <div
                  className={cn(
                    "relative flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center",
                    grade.fullyCorrect
                      ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-brand-50/50 to-white ring-1 ring-emerald-100"
                      : "border-brand-100 bg-gradient-to-br from-brand-50/80 to-white",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setAnswerLightbox(true)}
                    className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-white/80 bg-white/80 px-2 py-1 text-[9px] font-semibold text-gray-600 shadow-sm backdrop-blur transition hover:bg-white hover:text-gray-900"
                  >
                    <ZoomIn className="h-3 w-3" />
                    🔍 放大阅读
                  </button>
                  <div
                    className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full"
                    style={{
                      background: `conic-gradient(${
                        grade.fullyCorrect ? "#10B981" : "#10B981"
                      } ${
                        Math.max(0, Math.min(100, grade.score)) * 3.6
                      }deg, #E5E7EB 0deg)`,
                    }}
                  >
                    <div className="flex h-[82px] w-[82px] flex-col items-center justify-center rounded-full bg-white">
                      <span className="text-2xl font-bold tracking-tight text-gray-900">
                        {grade.fullyCorrect ? 100 : Math.round(grade.score)}
                      </span>
                      <span className="text-[8px] text-gray-400">
                        {grade.fullyCorrect ? "满分" : "得分"}
                      </span>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 pr-24">
                      <p className="text-sm font-bold text-gray-900">
                        {grade.fullyCorrect
                          ? "100分 / 回答完全正确"
                          : "批改摘要"}
                      </p>
                      {grade.fullyCorrect && (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[8px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          完全正确
                        </span>
                      )}
                      {collectedCount > 0 && (
                        <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[8px] font-semibold text-brand-700">
                          已归档 {collectedCount} 题
                        </span>
                      )}
                    </div>
                    <Markdown
                      content={grade.summary}
                      className="mt-1 text-[11px]"
                    />
                    {grade.advice && (
                      <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[9px] leading-relaxed text-amber-800">
                        {grade.advice}
                      </p>
                    )}
                  </div>
                </div>

                {collectedCount > 0 && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-[10px] text-brand-800">
                    <BookOpenCheck className="h-3.5 w-3.5" />
                    已自动将 {collectedCount} 道正确题目归入例题库
                    {activeGraph ? ` · ${activeGraph.name}` : ""}
                  </div>
                )}

                {wrongItems.length > 0 && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[10px] text-rose-700">
                    <XCircle className="h-3.5 w-3.5" />
                    {wrongItems.length} 道题需要订正，已自动存入错题本。
                  </div>
                )}

                <div className="mt-4 space-y-2.5">
                  {grade.items.map((item, index) => (
                    <GradeCard key={index} item={item} index={index} />
                  ))}
                </div>

                {grade.items.length > 0 && (
                  <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
                          <BookMarked className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-emerald-900">
                            {typicalSaved ? "已存入典型题库" : "选择要沉淀的题目"}
                          </p>
                          <p className="text-[9px] text-emerald-700">
                            {typicalSaved
                              ? "可到顶部「典型题库」查看"
                              : "作业中识别到的题目都可以加入；错题也可以作为订正例题"}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={saveTypical}
                        disabled={typicalSaved || typicalSelection.size === 0}
                        className={cn(
                          "btn text-xs",
                          typicalSaved
                            ? "cursor-default bg-white text-emerald-700 ring-1 ring-emerald-200"
                            : "bg-emerald-600 text-white hover:bg-emerald-700",
                        )}
                      >
                        {typicalSaved ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            已存入典型题库
                          </>
                        ) : (
                          <>加入典型题库（{typicalSelection.size} 题）</>
                        )}
                      </button>
                    </div>

                    <div className="mt-3 max-h-52 space-y-1.5 overflow-auto pr-1">
                      {grade.items.map((item, index) => (
                        <label
                          key={`${item.number}-${index}`}
                          className="flex cursor-pointer items-start gap-2 rounded-xl border border-emerald-100 bg-white/80 px-3 py-2 hover:border-emerald-300"
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 h-3.5 w-3.5 accent-emerald-600"
                            checked={typicalSelection.has(index)}
                            onChange={() => toggleTypical(index)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[10px] font-semibold text-gray-800">
                              第 {item.number} 题 · {item.question || "未识别题目"}
                            </span>
                            <span className="mt-0.5 block truncate text-[9px] text-gray-500">
                              {item.correct ? "已做对" : "错题"} · 知识点：
                              {item.knowledgePoint || "未标注"}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <section className="mt-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card p-4">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h2 className="text-sm font-bold text-gray-900">最近进入例题库</h2>
              <p className="text-[10px] text-gray-400">
                作业中做对的题会自动收录，可在知识树右侧查看
              </p>
            </div>
            <span className="chip-green">
              {exampleBank.filter((item) => item.source === "homework").length} 题
            </span>
          </div>
          {recentBank.length === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-200 px-3 py-6 text-center text-[10px] text-gray-400">
              还没有作业例题。批改一次作业后，这里会出现正确题目。
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {recentBank.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-gray-100 bg-gray-50/60 p-3"
                >
                  <p className="line-clamp-2 text-[10px] font-semibold leading-relaxed text-gray-700">
                    {item.question}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[9px] leading-relaxed text-gray-500">
                    答案：{item.answer}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[8px] text-gray-400">
                    <span className="rounded bg-white px-1.5 py-0.5 text-brand-700">
                      {item.nodeName || "未匹配知识点"}
                    </span>
                    <span>{formatDate(item.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card flex flex-col justify-center p-4">
          <p className="flex items-center gap-1.5 text-[10px] font-bold text-gray-700">
            <Sparkles className="h-3.5 w-3.5 text-brand-500" />
            批改后自动学习
          </p>
          <ul className="mt-2 space-y-2 text-[10px] leading-relaxed text-gray-500">
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-brand-500" />
              正确题目进入例题库
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-brand-500" />
              匹配知识点后同步到知识树
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-brand-500" />
              错误题目保留批注，便于订正
            </li>
          </ul>
        </div>
      </section>

      <ImageLightbox
        open={imageLightbox}
        onClose={() => setImageLightbox(false)}
        src={image}
        alt="作业原图"
        caption={imageName || "作业照片"}
      />
      <TextLightbox
        open={answerLightbox}
        onClose={() => setAnswerLightbox(false)}
        title={
          grade?.fullyCorrect ? "100分 · 回答完全正确" : "作业批改与解析"
        }
        subtitle={activeGraph?.name}
        markdown={gradeMarkdown}
      />
    </div>
  );
}

function GradeCard({ item, index }: { item: GradeItem; index: number }) {
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        item.correct
          ? "border-brand-100 bg-brand-50/30"
          : "border-rose-100 bg-rose-50/30",
      )}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold",
            item.correct
              ? "bg-brand-600 text-white"
              : "bg-rose-500 text-white",
          )}
        >
          {item.correct ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-[10px] font-bold text-gray-700">
              第 {item.number || index + 1} 题
            </p>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[8px] font-semibold",
                item.correct
                  ? "bg-brand-100 text-brand-700"
                  : "bg-rose-100 text-rose-700",
              )}
            >
              {item.correct ? "正确" : "错误"}
            </span>
            {item.knowledgePoint && (
              <span className="ml-auto max-w-[45%] truncate rounded bg-white px-1.5 py-0.5 text-[8px] text-gray-500">
                {item.knowledgePoint}
              </span>
            )}
          </div>
          <p className="mt-1 text-[10px] font-medium leading-relaxed text-gray-800">
            <InlineMarkdown content={item.question} />
          </p>
          <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
            <p className="rounded-lg bg-white/70 px-2 py-1 text-[9px] leading-relaxed text-gray-500">
              <span className="font-semibold text-gray-600">学生答案：</span>
              <InlineMarkdown content={item.studentAnswer || "未识别"} />
            </p>
            <p className="rounded-lg bg-white/70 px-2 py-1 text-[9px] leading-relaxed text-gray-500">
              <span className="font-semibold text-brand-700">正确答案：</span>
              <InlineMarkdown content={item.correctAnswer} />
            </p>
          </div>
          {item.comment && (
            <p
              className={cn(
                "mt-1.5 text-[9px] leading-relaxed",
                item.correct ? "text-brand-700" : "text-rose-700",
              )}
            >
              {item.comment}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
