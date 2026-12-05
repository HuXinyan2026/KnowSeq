"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  BrainCircuit,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Lightbulb,
  Loader2,
  MapPin,
  Pause,
  Pencil,
  RotateCcw,
  Save,
  ScanLine,
  Sparkles,
  Trash2,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { ImageLightbox, TextLightbox } from "@/components/Lightbox";
import { CLOUDBASE_MODE, diagnoseWithCloudBase, solveWithCloudBase } from "@/lib/cloudbase";
import {
  aiHeaders,
  cn,
  compressImage,
  formatDate,
  isImage,
  readApiError,
  uid,
} from "@/lib/client-utils";
import { InlineMarkdown, Markdown } from "@/components/Markdown";
import type {
  ApiSettings,
  Diagnosis,
  DiagnosisAnnotation,
  MistakeRecord,
  SolvedQuestion,
  StepStatus,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

const STEP_STYLES: Record<
  StepStatus,
  { label: string; icon: typeof Check; dot: string; chip: string }
> = {
  correct: {
    label: "正确",
    icon: Check,
    dot: "bg-brand-500 text-white",
    chip: "bg-brand-50 text-brand-700",
  },
  wrong: {
    label: "算错",
    icon: X,
    dot: "bg-rose-500 text-white",
    chip: "bg-rose-50 text-rose-700",
  },
  stuck: {
    label: "卡点",
    icon: Pause,
    dot: "bg-amber-500 text-white",
    chip: "bg-amber-50 text-amber-700",
  },
};

const SEVERITY_COLORS: Record<DiagnosisAnnotation["severity"], string> = {
  high: "bg-rose-500",
  medium: "bg-amber-500",
  low: "bg-blue-500",
};

function AnnotatedPhoto({
  image,
  annotations,
}: {
  image: string;
  annotations: DiagnosisAnnotation[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const probe = new Image();
    probe.onload = () => {
      if (probe.naturalWidth && probe.naturalHeight) {
        setRatio(probe.naturalWidth / probe.naturalHeight);
      }
    };
    probe.src = image;
  }, [image]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const width = element.clientWidth;
      if (!width) return;
      let nextWidth = width;
      let nextHeight = width / Math.max(0.25, ratio);
      if (nextHeight > 380) {
        nextHeight = 380;
        nextWidth = 380 * ratio;
      }
      setBox({ width: nextWidth, height: nextHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ratio]);

  return (
    <div
      ref={containerRef}
      className="flex h-[300px] w-full items-center justify-center overflow-hidden rounded-2xl border border-gray-200 bg-gray-100 sm:h-[380px]"
    >
      {box.width > 0 && (
        <div
          className="relative"
          style={{ width: box.width, height: box.height }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image}
            alt="错题照片"
            className="absolute inset-0 h-full w-full object-contain"
          />
          {annotations.map((annotation, index) => (
            <span
              key={`${annotation.x}-${annotation.y}-${index}`}
              className="group absolute z-10 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${annotation.x}%`, top: `${annotation.y}%` }}
            >
              <span
                className={cn(
                  "flex h-6 w-6 cursor-help items-center justify-center rounded-full border-2 border-white text-[9px] font-bold text-white shadow-md",
                  SEVERITY_COLORS[annotation.severity],
                )}
              >
                {index + 1}
              </span>
              <span className="pointer-events-none absolute left-1/2 top-7 z-20 hidden w-44 -translate-x-1/2 rounded-lg bg-gray-900 px-2.5 py-1.5 text-[10px] leading-relaxed text-white shadow-xl group-hover:block">
                {annotation.label}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MistakeBookView({
  mistakes,
  onMistakesChange,
  settings,
  onOpenSettings,
  notify,
}: {
  mistakes: MistakeRecord[];
  onMistakesChange: (mistakes: MistakeRecord[]) => void;
  settings: ApiSettings;
  onOpenSettings: () => void;
  notify: Notify;
}) {
  const [image, setImage] = useState("");
  const [imageName, setImageName] = useState("");
  const [cloudImageFile, setCloudImageFile] = useState<File | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [knowledgePoint, setKnowledgePoint] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [lastDiagnosedAnswer, setLastDiagnosedAnswer] = useState("");
  const [editingAnswer, setEditingAnswer] = useState(false);
  const [answerDraft, setAnswerDraft] = useState("");
  const [phase, setPhase] = useState<"idle" | "solving" | "diagnosing">(
    "idle",
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [imageLightbox, setImageLightbox] = useState(false);
  const [answerLightbox, setAnswerLightbox] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const running = phase !== "idle";

  const resetResult = () => {
    setQuestion("");
    setAnswer("");
    setKnowledgePoint("");
    setDifficulty("");
    setDiagnosis(null);
    setLastDiagnosedAnswer("");
    setEditingAnswer(false);
    setAnswerDraft("");
    setSaved(false);
    setError("");
    setPhase("idle");
    setImageLightbox(false);
    setAnswerLightbox(false);
  };

  const loadFile = async (file: File) => {
    if (running) {
      notify("info", "AI 正在处理当前题目", "请等待本轮诊断完成。");
      return;
    }
    if (!isImage(file)) {
      notify("error", "请选择图片", "错题本支持 JPG、PNG、WebP 等图片。");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      notify("error", "图片太大", "请选择 15MB 以内的图片。");
      return;
    }
    try {
      const dataUrl = await compressImage(file, 1600, 0.82);
      setImage(dataUrl);
      setImageName(file.name);
      const blob = await (await fetch(dataUrl)).blob();
      setCloudImageFile(
        new File([blob], `${Date.now()}-mistake.jpg`, {
          type: "image/jpeg",
        }),
      );
      setActiveId(null);
      resetResult();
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

  const requestDiagnosis = async (
    answerText: string,
    questionText: string,
  ): Promise<Diagnosis> => {
    if (CLOUDBASE_MODE) {
      if (!cloudImageFile) {
        throw new Error("图片还没有准备好，请重新选择错题照片。");
      }
      return diagnoseWithCloudBase(cloudImageFile, questionText, answerText);
    }
    const response = await fetch("/api/diagnose", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...aiHeaders(settings),
      },
      body: JSON.stringify({
        image,
        question: questionText,
        standardAnswer: answerText,
      }),
    });
    if (!response.ok) throw new Error(await readApiError(response));
    const payload = (await response.json()) as { data: Diagnosis };
    return payload.data;
  };

  const runDiagnosis = async () => {
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "AI 诊断需要调用模型。");
      onOpenSettings();
      return;
    }
    if (!CLOUDBASE_MODE && !settings.visionModel) {
      notify(
        "warning",
        "需要视觉模型",
        "请在设置中填写 qwen3-vl-plus、gpt-4o-mini 等支持图片的模型。",
      );
      onOpenSettings();
      return;
    }
    if (!image) {
      notify("warning", "先上传一道错题", "拍清楚题目和你的作答过程。");
      return;
    }

    setError("");
    setDiagnosis(null);
    setAnswer("");
    setQuestion("");
    setSaved(false);
    setPhase("solving");

    try {
      let solved: SolvedQuestion;
      if (CLOUDBASE_MODE) {
        if (!cloudImageFile) {
          throw new Error("图片还没有准备好，请重新选择错题照片。");
        }
        solved = await solveWithCloudBase(cloudImageFile);
      } else {
        const solveResponse = await fetch("/api/solve", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...aiHeaders(settings),
          },
          body: JSON.stringify({ image }),
        });
        if (!solveResponse.ok) {
          throw new Error(await readApiError(solveResponse));
        }
        const solvedPayload = (await solveResponse.json()) as {
          data: SolvedQuestion;
        };
        solved = solvedPayload.data;
      }
      if (!solved.answer?.trim()) {
        throw new Error("AI 没有生成有效标准答案，请重试。");
      }

      setQuestion(solved.question || "");
      setAnswer(solved.answer);
      setAnswerDraft(solved.answer);
      setKnowledgePoint(solved.knowledgePoint || "");
      setDifficulty(solved.difficulty || "");
      setPhase("diagnosing");

      const result = await requestDiagnosis(
        solved.answer,
        solved.question || "",
      );
      setDiagnosis(result);
      setLastDiagnosedAnswer(solved.answer);
      notify("success", "AI 诊断完成", "已生成标准答案并定位具体步骤。");
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "AI 诊断失败，请重试。";
      setError(message);
      notify("error", "AI 诊断失败", message);
    } finally {
      setPhase("idle");
    }
  };

  const rediagnose = async () => {
    if (!answer.trim()) {
      notify("warning", "还没有标准答案", "请先让 AI 生成答案。");
      return;
    }
    setPhase("diagnosing");
    setError("");
    try {
      const result = await requestDiagnosis(answer, question);
      setDiagnosis(result);
      setLastDiagnosedAnswer(answer);
      setSaved(false);
      notify("success", "已按当前答案重新诊断");
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "重新诊断失败。";
      setError(message);
      notify("error", "重新诊断失败", message);
    } finally {
      setPhase("idle");
    }
  };

  const saveAnswerEdit = () => {
    if (!answerDraft.trim()) {
      notify("warning", "答案不能为空");
      return;
    }
    setAnswer(answerDraft.trim());
    setEditingAnswer(false);
    setSaved(false);
    notify("success", "已保存人工修正", "如有需要，可重新运行步骤诊断。");
  };

  const saveMistake = () => {
    if (!diagnosis || !image) return;
    const existing = activeId
      ? mistakes.find((item) => item.id === activeId)
      : undefined;
    const record: MistakeRecord = {
      id: activeId ?? uid("mistake"),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      image,
      question: question.trim(),
      standardAnswer: answer.trim(),
      diagnosis,
      knowledgePoint,
      difficulty,
      question_type: "wrong",
    };
    const next = activeId
      ? mistakes.map((item) => (item.id === activeId ? record : item))
      : [record, ...mistakes];
    onMistakesChange(next.slice(0, 30));
    setActiveId(record.id);
    setSaved(true);
    notify(
      "success",
      activeId ? "错题已更新" : "已加入错题本",
      "学情分析会使用这份真实的诊断记录。",
    );
  };

  const loadMistake = (record: MistakeRecord) => {
    setImage(record.image);
    setImageName("历史错题");
    if (CLOUDBASE_MODE && record.image) {
      void (async () => {
        try {
          const blob = await (await fetch(record.image)).blob();
          setCloudImageFile(
            new File([blob], "history-mistake.jpg", { type: "image/jpeg" }),
          );
        } catch {
          setCloudImageFile(null);
        }
      })();
    }
    setQuestion(record.question);
    setAnswer(record.standardAnswer);
    setAnswerDraft(record.standardAnswer);
    setKnowledgePoint(record.knowledgePoint ?? "");
    setDifficulty(record.difficulty ?? "");
    setDiagnosis(record.diagnosis);
    setLastDiagnosedAnswer(record.standardAnswer);
    setActiveId(record.id);
    setSaved(true);
    setEditingAnswer(false);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const deleteMistake = (id: string) => {
    if (!window.confirm("确定从错题本删除这道题吗？")) return;
    onMistakesChange(mistakes.filter((item) => item.id !== id));
    if (activeId === id) {
      setImage("");
      setImageName("");
      setCloudImageFile(null);
      setActiveId(null);
      resetResult();
    }
    notify("success", "已删除错题");
  };

  const answerStale =
    Boolean(diagnosis) &&
    Boolean(lastDiagnosedAnswer) &&
    answer.trim() !== lastDiagnosedAnswer.trim();

  const readMarkdown = [
    answer ? `### 标准答案\n\n${answer}` : "",
    diagnosis
      ? `### 核心诊断\n\n${diagnosis.summary}${
          diagnosis.whereStuck ? `\n\n**卡点：** ${diagnosis.whereStuck}` : ""
        }`
      : "",
    diagnosis && diagnosis.steps.length > 0
      ? `### 分步过程\n\n${diagnosis.steps
          .map(
            (step, index) =>
              `**${index + 1}. ${step.step}**（${
                step.status === "correct"
                  ? "正确"
                  : step.status === "wrong"
                    ? "算错"
                    : "卡点"
              }）\n\n${step.comment || "已检查这一阶段。"}`,
          )
          .join("\n\n")}`
      : "",
    diagnosis && diagnosis.correctSolution.length > 0
      ? `### 正确解法\n\n${diagnosis.correctSolution
          .map((item) => `- ${item}`)
          .join("\n")}`
      : "",
    diagnosis?.advice ? `### 练习建议\n\n${diagnosis.advice}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-10 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Mistake Lab
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            拍一张错题，AI 从解题到诊断全自动。
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
            不需要你输入标准答案。AI 先完整解题，再对照你的作答过程，指出第一处算错或卡壳。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip">
            <BrainCircuit className="h-3 w-3" /> AI 自动解题
          </span>
          <span
            className={cn(
              "chip",
              settings.visionModel
                ? "border-brand-200 bg-brand-50 text-brand-700"
                : "border-amber-200 bg-amber-50 text-amber-700",
            )}
          >
            <Camera className="h-3 w-3" />
            {settings.visionModel || "未配置视觉模型"}
          </span>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)]">
        <section className="card flex min-h-[720px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <h2 className="section-title">题目照片</h2>
              <p className="mt-0.5 text-[10px] text-gray-400">
                拍入题目和你的作答过程
              </p>
            </div>
            {image && (
              <button
                type="button"
                onClick={() => {
                  setImage("");
                  setImageName("");
                  setCloudImageFile(null);
                  setActiveId(null);
                  resetResult();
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
                  "relative flex min-h-[280px] flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition",
                  dragActive
                    ? "border-brand-400 bg-brand-50/70"
                    : "border-gray-200 bg-gray-50/50",
                )}
              >
                <div className="dot-paper pointer-events-none absolute inset-0 opacity-30" />
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
                  <Camera className="h-6 w-6" />
                </div>
                <p className="relative mt-4 text-sm font-semibold text-gray-800">
                  拍下题目与手写作答
                </p>
                <p className="relative mt-1 max-w-xs text-[10px] leading-relaxed text-gray-500">
                  AI 会自动识别题目、生成标准答案，再对照你的步骤判断卡点。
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
              <>
                <div className="relative">
                  <div
                    className="relative cursor-zoom-in"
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
                    <AnnotatedPhoto
                      image={image}
                      annotations={diagnosis?.annotations ?? []}
                    />
                    <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-gray-900/65 px-2 py-1 text-[9px] text-white backdrop-blur">
                      <ZoomIn className="h-2.5 w-2.5" />
                      点击放大
                    </span>
                  </div>
                  <div className="absolute left-2 top-2 max-w-[70%] truncate rounded-lg bg-white/90 px-2 py-1 text-[9px] font-medium text-gray-600 shadow-sm backdrop-blur">
                    {imageName || "错题照片"}
                  </div>
                  {diagnosis && diagnosis.annotations.length > 0 && (
                    <div className="absolute bottom-2 right-2 rounded-lg bg-gray-900/75 px-2 py-1 text-[9px] text-white backdrop-blur">
                      {diagnosis.annotations.length} 条批注
                    </div>
                  )}
                </div>
              </>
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

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="label mb-0">AI 识别出的题目</label>
                {knowledgePoint && (
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[9px] font-medium text-blue-700">
                    {knowledgePoint}
                  </span>
                )}
              </div>
              <div className="min-h-[78px] rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2.5 text-[11px] leading-relaxed text-gray-600">
                {question ? (
                  <InlineMarkdown content={question} />
                ) : (
                  <span className="text-gray-400">
                    上传图片后点击 AI 诊断，题目会自动识别到这里。
                  </span>
                )}
              </div>
            </div>

            {running && (
              <div className="rounded-xl border border-brand-100 bg-brand-50/70 p-3">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
                  <p className="text-[11px] font-medium text-brand-800">
                    {phase === "solving"
                      ? "AI 正在推导标准答案…"
                      : "正在对照标准答案，逐步骤诊断…"}
                  </p>
                </div>
                <div className="mt-2 flex items-center gap-2 text-[9px] text-brand-700/70">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5",
                      phase === "solving"
                        ? "bg-brand-600 text-white"
                        : "bg-brand-100",
                    )}
                  >
                    1 生成答案
                  </span>
                  <ArrowRight className="h-2.5 w-2.5" />
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5",
                      phase === "diagnosing"
                        ? "bg-brand-600 text-white"
                        : "bg-brand-100",
                    )}
                  >
                    2 步骤诊断
                  </span>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[10px] leading-relaxed text-rose-700">
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <p>{error}</p>
                  {answer && (
                    <button
                      type="button"
                      onClick={() => void rediagnose()}
                      className="mt-1 font-semibold underline underline-offset-2"
                    >
                      用当前答案重试诊断
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="mt-auto">
              <button
                type="button"
                onClick={() => void runDiagnosis()}
                disabled={running || !image}
                className="btn-primary w-full py-3"
              >
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    AI 正在解题与诊断
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    AI 诊断
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              <p className="mt-2 text-center text-[9px] text-gray-400">
                只需要一张照片 · 不再手动输入标准答案
              </p>
            </div>
          </div>
        </section>

        <section className="card flex min-h-[720px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="section-title">AI 标准答案与分步诊断</h2>
                {diagnosis && (
                  <span className="chip border-rose-200 bg-rose-50 text-rose-700">
                    {diagnosis.errorType}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-gray-400">
                {answer
                  ? "先确认答案，再查看卡点"
                  : "AI 会先完整解出这道题"}
              </p>
            </div>
            {answer && !editingAnswer && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAnswerLightbox(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2 py-1 text-[10px] font-medium text-brand-700 transition hover:bg-brand-100"
                >
                  <ZoomIn className="h-3 w-3" />
                  🔍 放大阅读
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAnswerDraft(answer);
                    setEditingAnswer(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-800"
                >
                  <Pencil className="h-3 w-3" />
                  人工修正
                </button>
              </div>
            )}
          </div>

          {!answer && !running ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-300 shadow-card">
                <ScanLine className="h-8 w-8" />
                <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white shadow">
                  <Sparkles className="h-3 w-3" />
                </span>
              </div>
              <h3 className="mt-5 text-base font-semibold text-gray-800">
                等待 AI 解题
              </h3>
              <p className="mt-1.5 max-w-sm text-[11px] leading-relaxed text-gray-500">
                上传错题后点击 AI 诊断。你会先看到一份可修正的标准答案，再看到逐步骤卡点分析。
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {["识别题目", "生成答案", "定位卡点"].map((item, index) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[9px] text-gray-500"
                  >
                    <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-gray-100 text-[8px] font-bold">
                      {index + 1}
                    </span>
                    {item}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="p-4">
                <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50/80 to-white p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </span>
                    <p className="text-[11px] font-bold text-brand-900">
                      AI 标准答案
                    </p>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[8px] font-medium text-brand-700 ring-1 ring-brand-100">
                      可人工修正
                    </span>
                    {difficulty && (
                      <span className="ml-auto rounded-full bg-amber-50 px-2 py-0.5 text-[8px] text-amber-700">
                        {difficulty}
                      </span>
                    )}
                  </div>

                  {editingAnswer ? (
                    <div>
                      <textarea
                        value={answerDraft}
                        onChange={(event) => setAnswerDraft(event.target.value)}
                        rows={7}
                        className="input resize-none bg-white text-[11px] leading-relaxed"
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setAnswerDraft(answer);
                            setEditingAnswer(false);
                          }}
                          className="btn-ghost px-3 py-1.5 text-[10px]"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={saveAnswerEdit}
                          className="btn-primary px-3 py-1.5 text-[10px]"
                        >
                          <Save className="h-3 w-3" />
                          保存修正
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Markdown content={answer} className="text-[11px]" />
                  )}

                  {answerStale && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[9px] text-amber-800">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      答案已修改，当前诊断基于旧答案。
                      <button
                        type="button"
                        onClick={() => void rediagnose()}
                        className="ml-auto inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                      >
                        <RotateCcw className="h-3 w-3" />
                        重新诊断
                      </button>
                    </div>
                  )}
                </div>

                {running && phase === "diagnosing" && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-brand-100 bg-brand-50/60 px-3 py-2.5 text-[10px] text-brand-800">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    对照学生作答，逐行寻找第一处偏差…
                  </div>
                )}

                {diagnosis ? (
                  <div className="mt-4 space-y-4">
                    <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-3.5">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                          <AlertTriangle className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-[9px] font-bold uppercase tracking-wider text-rose-500">
                            核心诊断
                          </p>
                          <p className="mt-1 text-[12px] font-semibold leading-relaxed text-rose-950">
                            {diagnosis.summary}
                          </p>
                          {diagnosis.whereStuck && (
                            <p className="mt-2 rounded-lg border border-rose-100 bg-white/70 px-2.5 py-2 text-[10px] leading-relaxed text-rose-800">
                              <span className="font-semibold">卡点：</span>
                              {diagnosis.whereStuck}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {diagnosis.steps.length > 0 && (
                      <div>
                        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                          <BookOpenCheck className="h-3.5 w-3.5 text-brand-600" />
                          分步诊断
                        </p>
                        <div className="relative space-y-2 pl-1">
                          <span className="absolute bottom-3 left-[13px] top-3 w-px bg-gray-200" />
                          {diagnosis.steps.map((step, index) => {
                            const style = STEP_STYLES[step.status];
                            const Icon = style.icon;
                            return (
                              <div
                                key={index}
                                className="relative flex gap-3 rounded-xl border border-gray-100 bg-white p-3"
                              >
                                <span
                                  className={cn(
                                    "relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                                    style.dot,
                                  )}
                                >
                                  <Icon className="h-3 w-3" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="text-[10px] font-semibold leading-relaxed text-gray-800">
                                      {step.step}
                                    </p>
                                    <span
                                      className={cn(
                                        "shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-semibold",
                                        style.chip,
                                      )}
                                    >
                                      {style.label}
                                    </span>
                                  </div>
                                  {step.comment && (
                                    <p className="mt-1 text-[9px] leading-relaxed text-gray-500">
                                      {step.comment}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {diagnosis.annotations.length > 0 && (
                      <div className="rounded-xl border border-gray-100 bg-white p-3">
                        <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold text-gray-700">
                          <MapPin className="h-3.5 w-3.5 text-rose-500" />
                          图片批注
                        </p>
                        <div className="space-y-1.5">
                          {diagnosis.annotations.map((annotation, index) => (
                            <div
                              key={index}
                              className="flex items-start gap-2 text-[10px] leading-relaxed text-gray-600"
                            >
                              <span
                                className={cn(
                                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[7px] font-bold text-white",
                                  SEVERITY_COLORS[annotation.severity],
                                )}
                              >
                                {index + 1}
                              </span>
                              {annotation.label}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {diagnosis.correctSolution.length > 0 && (
                      <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3.5">
                        <p className="mb-2 text-[10px] font-bold text-brand-800">
                          正确解法
                        </p>
                        <ol className="space-y-1.5">
                          {diagnosis.correctSolution.map((item, index) => (
                            <li
                              key={index}
                              className="flex gap-2 text-[10px] leading-relaxed text-gray-700"
                            >
                              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[7px] font-bold text-white">
                                {index + 1}
                              </span>
                              {item}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {diagnosis.advice && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/60 p-3">
                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <div>
                          <p className="text-[9px] font-bold text-amber-800">
                            下一步怎么练
                          </p>
                          <p className="mt-0.5 text-[10px] leading-relaxed text-amber-900">
                            {diagnosis.advice}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  !running && (
                    <div className="mt-3 rounded-xl border border-dashed border-gray-200 p-4 text-center">
                      <p className="text-[10px] text-gray-500">
                        标准答案已生成，但还没有分步诊断。
                      </p>
                      <button
                        type="button"
                        onClick={() => void rediagnose()}
                        className="btn-secondary mt-2 px-3 py-1.5 text-[10px]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        开始分步诊断
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className="sticky bottom-0 mt-auto flex items-center justify-between gap-2 border-t border-gray-100 bg-white/95 px-4 py-3 backdrop-blur">
                <p className="text-[9px] text-gray-400">
                  {activeId ? "可更新原记录" : "保存后会出现在下方错题本"}
                </p>
                <button
                  type="button"
                  onClick={saveMistake}
                  disabled={!diagnosis || saved}
                  className={cn(
                    "btn text-[10px]",
                    !diagnosis || saved
                      ? "cursor-not-allowed bg-gray-100 text-gray-400"
                      : "btn-primary",
                  )}
                >
                  {saved ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      已保存
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      保存到错题本
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {mistakes.length > 0 && (
        <section className="mt-5">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-gray-900">
                我的错题本
              </h2>
              <p className="text-[10px] text-gray-400">
                {mistakes.length} 道真实诊断记录 · 点击卡片继续查看
              </p>
            </div>
            <span className="chip-green">
              <BookOpenCheck className="h-3 w-3" />
              本地保存
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {mistakes.map((record) => (
              <div
                key={record.id}
                role="button"
                tabIndex={0}
                onClick={() => loadMistake(record)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    loadMistake(record);
                  }
                }}
                className={cn(
                  "group card relative cursor-pointer overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-lift",
                  activeId === record.id && "ring-2 ring-brand-300",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={record.image}
                  alt={record.diagnosis.summary}
                  loading="lazy"
                  className="h-28 w-full bg-gray-100 object-cover transition duration-500 group-hover:scale-[1.02]"
                />
                <div className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[8px] font-semibold text-rose-700">
                      {record.diagnosis.errorType}
                    </span>
                    <span className="text-[8px] text-gray-400">
                      {formatDate(record.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[10px] font-medium leading-relaxed text-gray-700">
                    {record.diagnosis.summary}
                  </p>
                  <p className="mt-1 line-clamp-1 text-[9px] text-gray-400">
                    {record.knowledgePoint || record.question || "图片错题"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    deleteMistake(record.id);
                  }}
                  className="absolute right-2 top-2 z-10 rounded-lg bg-white/90 p-1.5 text-gray-500 opacity-0 shadow-sm backdrop-blur transition hover:text-rose-600 group-hover:opacity-100"
                  aria-label="删除错题"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <ImageLightbox
        open={imageLightbox}
        onClose={() => setImageLightbox(false)}
        src={image}
        alt="错题原图"
        caption={imageName || "错题照片"}
      />
      <TextLightbox
        open={answerLightbox}
        onClose={() => setAnswerLightbox(false)}
        title="AI 标准答案与分步诊断"
        subtitle={knowledgePoint || "完整解题过程"}
        markdown={readMarkdown}
      />
    </div>
  );
}
