"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Cloud,
  FileText,
  Layers3,
  Lightbulb,
  Loader2,
  Network,
  Presentation,
  ScanLine,
  Sparkles,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { GraphTree } from "@/components/GraphTree";
import {
  CLOUDBASE_MODE,
  parsePdfWithCloudBase,
  type CloudProgress,
  type CloudTreeResult,
} from "@/lib/cloudbase";
import {
  aiHeaders,
  cn,
  formatBytes,
  readApiError,
} from "@/lib/client-utils";
import type {
  ApiSettings,
  CoursewareParseResult,
  CoursewareProgressEvent,
  CoursewareStage,
  KnowledgeGraph,
  KnowledgeNode,
  Subject,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

function isSupported(file: File) {
  return (
    file.type === "application/pdf" ||
    /\.pdf$/i.test(file.name) ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    /\.pptx$/i.test(file.name)
  );
}

const STAGES: { key: CoursewareStage; label: string }[] = [
  { key: "reading", label: "读取文件" },
  { key: "rendering", label: "逐页渲染" },
  { key: "vision", label: "视觉识别" },
  { key: "structuring", label: "结构化" },
  { key: "merging", label: "合并去重" },
  { key: "saving", label: "写入图谱" },
];

function cloudStage(event: CloudProgress): CoursewareStage {
  if (event.phase === "uploading") return "reading";
  if (event.phase === "parsing") return "structuring";
  if (event.phase === "polling") return "structuring";
  return "saving";
}

function mapCloudResult(
  payload: CloudTreeResult,
  file: File,
): CoursewareParseResult {
  const nodes: KnowledgeNode[] = payload.nodes.map((node, index) => {
    const examples = (node.examples ?? [])
      .filter((item) => item?.question?.trim())
      .map((item, exampleIndex) => ({
        id: item.id || `cloud_${index}_ex_${exampleIndex}`,
        question: item.question ?? "",
        answer: item.answer || "解析见课件原文。",
        source: "courseware" as const,
      }));
    const isExample =
      node.type === "point" &&
      examples.length > 0 &&
      /例|example/i.test(node.name);

    return {
      id: node.id || `cloud_${index + 1}`,
      name: node.name,
      parent_id: node.parent_id ?? null,
      type: isExample ? "example" : "knowledge",
      structureType:
        node.type === "chapter" ||
        node.type === "section" ||
        node.type === "point"
          ? node.type
          : undefined,
      level: node.level,
      note: node.summary,
      definition: node.definition,
      properties: node.properties,
      theorems: node.theorems,
      formulas: node.formulas,
      examples: examples.length > 0 ? examples : undefined,
    };
  });

  return {
    nodes,
    fileName: file.name,
    chars: payload.originalChars ?? 0,
    truncated: payload.truncated ?? false,
    model: "cloudbase",
    pages: payload.pages,
    scanned: false,
    warnings: payload.warning ? [payload.warning] : [],
    pageStart: 1,
    pageEnd: payload.pages || 1,
    totalPages: payload.pages,
    hasMore: false,
    batchNodeCount: nodes.length,
  };
}

export function CoursewareView({
  settings,
  activeGraph,
  activeSubject,
  onOpenSettings,
  onImport,
  onGoKnowledge,
  notify,
}: {
  settings: ApiSettings;
  activeGraph: KnowledgeGraph | null;
  activeSubject: Subject | null;
  onOpenSettings: () => void;
  onImport: (nodes: KnowledgeNode[]) => void;
  onGoKnowledge: () => void;
  notify: Notify;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [result, setResult] = useState<CoursewareParseResult | null>(null);
  const [phase, setPhase] = useState<"idle" | "parsing" | "importing">("idle");
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [previewSelectedId, setPreviewSelectedId] = useState<string | null>(
    null,
  );
  const [imported, setImported] = useState(false);
  const [autoSavedName, setAutoSavedName] = useState("");
  const [pageStart, setPageStart] = useState(1);
  const [pageEnd, setPageEnd] = useState(10);
  const [rangeMode, setRangeMode] = useState<"range" | "file">("range");
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState("");
  const [stage, setStage] = useState<CoursewareStage | "">("");
  const [pageInfo, setPageInfo] = useState<{ page: number; total: number } | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const reset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setFile(null);
    setResult(null);
    setError("");
    setImported(false);
    setAutoSavedName("");
    setPageStart(1);
    setPageEnd(10);
    setRangeMode("range");
    setProgress(0);
    setProgressMessage("");
    setStage("");
    setPageInfo(null);
    setPhase("idle");
  };

  const addFile = (next: File) => {
    if (!isSupported(next)) {
      notify(
        "error",
        "文件格式不支持",
        "请上传 PDF 或 PPTX。旧版 .ppt 请先另存为 PDF/PPTX。",
      );
      return;
    }
    if (next.size > 50 * 1024 * 1024) {
      notify("error", "文件太大", "单个文件最大 50MB。");
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(next);
    setPreviewUrl(url);
    setFile(next);
    setResult(null);
    setError("");
    setImported(false);
    setAutoSavedName("");
    setPageStart(1);
    setPageEnd(10);
    setRangeMode("range");
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const next = event.dataTransfer.files?.[0];
    if (next) addFile(next);
  };

  const finalize = (payload: CoursewareParseResult) => {
    setProgress(100);
    setStage("saving");
    setResult(payload);
    setPageStart(payload.pageStart ?? 1);
    setPageEnd(payload.pageEnd ?? 1);
    setPreviewSelectedId(
      payload.nodes.find((node) => !node.parent_id)?.id ?? null,
    );

    if (activeGraph) {
      onImport(payload.nodes);
      setImported(true);
      setAutoSavedName(activeGraph.name);
      setProgressMessage(
        payload.model === "cloudbase"
          ? `整份 PDF 已自动写入「${activeGraph.name}」`
          : `第 ${payload.pageStart}～${payload.pageEnd} 页已自动写入「${activeGraph.name}」`,
      );
      notify(
        "success",
        payload.model === "cloudbase"
          ? "CloudBase 解析完成，已自动存入图谱"
          : "本批课件已合并并自动存入图谱",
        `共 ${payload.nodes.filter((node) => node.type !== "example").length} 个知识点、${
          payload.nodes.filter((node) => node.type === "example").length
        } 道例题。`,
      );
    } else {
      setProgressMessage("解析完成，但还没有选择目标图谱");
      notify(
        "warning",
        "解析完成，尚未保存",
        "请先在左侧选择或新建图谱，再点击“写入当前图谱”。",
      );
    }
  };

  const parse = async (
    startPage = pageStart,
    endPage = pageEnd,
    keepResult = false,
  ) => {
    if (!file) {
      notify("warning", "先选择一个课件文件");
      return;
    }
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "课件解析会调用文本模型。");
      onOpenSettings();
      return;
    }
    if (!CLOUDBASE_MODE && (startPage < 1 || endPage < startPage)) {
      notify("warning", "页码范围不正确", "结束页必须不小于起始页。");
      return;
    }
    if (
      CLOUDBASE_MODE &&
      file.type !== "application/pdf" &&
      !/\.pdf$/i.test(file.name)
    ) {
      notify(
        "warning",
        "CloudBase 版本暂只支持 PDF",
        "当前云函数只接入了 PDF 文本提取；PPTX 请继续使用本地 API 版本。",
      );
      return;
    }

    setPhase("parsing");
    setError("");
    if (!keepResult) setResult(null);
    setImported(false);
    setAutoSavedName("");
    setProgress(2);
    setProgressMessage(
      CLOUDBASE_MODE
        ? "正在准备上传到 CloudBase…"
        : `正在准备第 ${startPage}～${endPage} 页…`,
    );
    setStage("reading");
    setPageInfo(null);

    try {
      if (CLOUDBASE_MODE) {
        const cloud = await parsePdfWithCloudBase(file, (event) => {
          setProgress((current) => Math.max(current, event.progress));
          setProgressMessage(event.message);
          setStage(cloudStage(event));
        });
        finalize(mapCloudResult(cloud, file));
        return;
      }

      const form = new FormData();
      form.append("file", file);
      form.append("pageStart", String(startPage));
      form.append("pageEnd", String(endPage));
      form.append(
        "existingNodes",
        JSON.stringify(result?.nodes ?? activeGraph?.nodes ?? []),
      );
      const response = await fetch("/api/courseware", {
        method: "POST",
        headers: aiHeaders(settings),
        body: form,
      });

      if (!response.ok) throw new Error(await readApiError(response));
      if (!response.body) {
        throw new Error("浏览器无法读取解析进度，请更换浏览器后重试。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const state: { data: CoursewareParseResult | null } = { data: null };

      const handleEvent = (event: CoursewareProgressEvent) => {
        if (event.type === "progress") {
          if (typeof event.progress === "number") {
            setProgress((current) => Math.max(current, event.progress ?? 0));
          }
          if (event.message) setProgressMessage(event.message);
          if (event.stage) setStage(event.stage);
          if (event.page && event.totalPages) {
            setPageInfo({ page: event.page, total: event.totalPages });
          }
          return;
        }
        if (event.type === "result" && event.data) {
          state.data = event.data;
          return;
        }
        if (event.type === "error") {
          throw new Error(event.error || "课件解析失败");
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex >= 0) {
          const line = buffer.slice(0, newlineIndex).trim();
          buffer = buffer.slice(newlineIndex + 1);
          if (line) handleEvent(JSON.parse(line) as CoursewareProgressEvent);
          newlineIndex = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        handleEvent(JSON.parse(buffer.trim()) as CoursewareProgressEvent);
      }
      if (!state.data) {
        throw new Error("解析结束但没有收到知识点数据，请重试。");
      }

      const payload = state.data;
      finalize(payload);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "课件解析失败，请重试。";
      setError(message);
      setStage("");
      setProgress(0);
      notify("error", "课件解析失败", message);
    } finally {
      setPhase("idle");
    }
  };

  const confirmImport = () => {
    if (!result) return;
    if (!activeGraph) {
      notify(
        "warning",
        "还没有选中图谱",
        "请先在左侧选择一个图谱，或新建图谱后再导入。",
      );
      return;
    }
    setPhase("importing");
    onImport(result.nodes);
    setImported(true);
    setAutoSavedName(activeGraph.name);
    setPhase("idle");
    notify(
      "success",
      "已并入知识图谱",
      `已追加到「${activeGraph.name}」，例题会以黄色节点显示。`,
    );
  };

  const isPdf = file ? /\.pdf$/i.test(file.name) || file.type === "application/pdf" : false;
  const counts = {
    knowledge:
      result?.nodes.filter((node) => node.type !== "example").length ?? 0,
    examples: result?.nodes.filter((node) => node.type === "example").length ?? 0,
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-10 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Courseware Import
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            课件录入 · 自动分离知识点与例题。
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
            上传 PDF 或 PPTX，AI 解析章节结构，强制区分普通知识点与黄色例题节点，并自动写入左侧选中的图谱。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip">
            <Layers3 className="h-3 w-3" />
            目标：{activeGraph?.name ?? "未选择图谱"}
          </span>
          {activeSubject && (
            <span className="chip">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: activeSubject.color }}
              />
              {activeSubject.name}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)]">
        <section className="card flex min-h-[720px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <h2 className="section-title">上传课件</h2>
              <p className="mt-0.5 text-[10px] text-gray-400">
                PDF / PPTX · 最大 50MB
              </p>
            </div>
            {file && (
              <button
                type="button"
                onClick={reset}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-gray-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <X className="h-3 w-3" />
                清空
              </button>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-3.5 p-4">
            {!file ? (
              <div
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => inputRef.current?.click()}
                className={cn(
                  "relative flex min-h-[330px] flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition",
                  dragActive
                    ? "border-brand-400 bg-brand-50/70"
                    : "border-gray-200 bg-gray-50/50 hover:border-brand-300",
                )}
              >
                <div className="dot-paper pointer-events-none absolute inset-0 opacity-30" />
                <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
                  <UploadCloud className="h-7 w-7" />
                </div>
                <p className="relative mt-4 text-sm font-semibold text-gray-800">
                  拖入课件，或点击选择
                </p>
                <p className="relative mt-1 text-[10px] leading-relaxed text-gray-500">
                  支持文字型 PDF、扫描版 PDF（需视觉模型）与 PPTX
                </p>
                <div className="relative mt-4 flex gap-2">
                  <span className="chip">
                    <FileText className="h-3 w-3 text-rose-500" />
                    PDF
                  </span>
                  <span className="chip">
                    <Presentation className="h-3 w-3 text-amber-500" />
                    PPTX
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative overflow-hidden rounded-2xl border border-gray-200 bg-gray-100">
                  {isPdf ? (
                    <iframe
                      src={previewUrl}
                      title={file.name}
                      className="h-[400px] w-full bg-white"
                    />
                  ) : (
                    <div className="flex h-[250px] flex-col items-center justify-center gap-3 bg-gradient-to-b from-amber-50/60 to-white">
                      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                        <Presentation className="h-6 w-6" />
                      </span>
                      <p className="max-w-[80%] truncate text-xs font-semibold text-gray-700">
                        {file.name}
                      </p>
                      <p className="text-[10px] text-gray-400">
                        {formatBytes(file.size)} · 解析后预览图谱
                      </p>
                    </div>
                  )}
                  <span className="absolute left-2 top-2 rounded-lg bg-white/90 px-2 py-1 text-[9px] font-medium text-gray-600 shadow-sm backdrop-blur">
                    {isPdf ? "PDF 课件" : "PPTX 课件"}
                  </span>
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2 text-[9px] text-gray-500">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span>{formatBytes(file.size)}</span>
                </div>

                {CLOUDBASE_MODE ? (
                  <div className="flex items-center gap-2 rounded-xl border border-brand-100 bg-brand-50/70 px-3 py-2.5 text-[9px] leading-relaxed text-brand-800">
                    <Cloud className="h-3.5 w-3.5 shrink-0" />
                    CloudBase 云函数将解析整份 PDF 并写入当前图谱；长文档会自动转为
                    taskId 轮询。
                  </div>
                ) : (
                  <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-semibold text-gray-700">
                        解析范围
                      </p>
                      <p className="mt-0.5 text-[8px] text-gray-400">
                        分批提取，每批最多 30 页；结果会与已有树合并
                      </p>
                    </div>
                    <div className="flex rounded-lg bg-gray-100 p-0.5">
                      <button
                        type="button"
                        onClick={() => setRangeMode("range")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[9px] font-semibold transition",
                          rangeMode === "range"
                            ? "bg-white text-brand-700 shadow-sm"
                            : "text-gray-500",
                        )}
                      >
                        指定页码
                      </button>
                      <button
                        type="button"
                        onClick={() => setRangeMode("file")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[9px] font-semibold transition",
                          rangeMode === "file"
                            ? "bg-white text-brand-700 shadow-sm"
                            : "text-gray-500",
                        )}
                      >
                        按文件分批
                      </button>
                    </div>
                  </div>

                  {rangeMode === "range" ? (
                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5">
                        <span className="text-[9px] text-gray-400">第</span>
                        <input
                          type="number"
                          min={1}
                          max={result?.totalPages}
                          value={pageStart}
                          disabled={phase === "parsing"}
                          onChange={(event) => {
                            const next = Math.max(
                              1,
                              Number(event.target.value) || 1,
                            );
                            setPageStart(next);
                            setPageEnd((current) =>
                              Math.max(current, next),
                            );
                          }}
                          className="w-12 bg-transparent text-center text-[11px] font-semibold text-gray-800 outline-none"
                          aria-label="起始页"
                        />
                        <span className="text-[9px] text-gray-400">页 到</span>
                        <input
                          type="number"
                          min={pageStart}
                          max={result?.totalPages}
                          value={pageEnd}
                          disabled={phase === "parsing"}
                          onChange={(event) =>
                            setPageEnd(
                              Math.max(
                                pageStart,
                                Number(event.target.value) || pageStart,
                              ),
                            )
                          }
                          className="w-12 bg-transparent text-center text-[11px] font-semibold text-gray-800 outline-none"
                          aria-label="结束页"
                        />
                        <span className="text-[9px] text-gray-400">页</span>
                      </div>
                      {result?.totalPages && (
                        <span className="shrink-0 text-[8px] text-gray-400">
                          共 {result.totalPages} 页
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-brand-50/70 px-2.5 py-2 text-[9px] leading-relaxed text-brand-800">
                      <Layers3 className="h-3.5 w-3.5 shrink-0" />
                      从第 1 页开始按 30 页一批自动推进；每批完成后点“继续提取下一批”。
                    </div>
                  )}
                </div>
                )}

                {phase === "parsing" && (
                  <div className="rounded-xl border border-brand-100 bg-brand-50/70 p-3.5">
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-600" />
                      <p className="min-w-0 flex-1 text-[11px] font-medium leading-relaxed text-brand-800">
                        {progressMessage || "正在解析课件…"}
                      </p>
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-brand-700">
                        {Math.round(progress)}%
                      </span>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-brand-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-400 via-brand-500 to-teal-500 transition-all duration-500"
                        style={{ width: `${Math.max(2, progress)}%` }}
                      />
                    </div>
                    {pageInfo && (
                      <p className="mt-1.5 text-[9px] text-brand-700/70">
                        正在处理第 {pageInfo.page}/{pageInfo.total} 页
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {STAGES.map((item) => {
                        const currentIndex = STAGES.findIndex(
                          (entry) => entry.key === stage,
                        );
                        const itemIndex = STAGES.findIndex(
                          (entry) => entry.key === item.key,
                        );
                        const active = item.key === stage;
                        const passed = itemIndex < currentIndex;
                        return (
                          <span
                            key={item.key}
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[8px] font-medium",
                              active
                                ? "bg-brand-600 text-white"
                                : passed
                                  ? "bg-brand-100 text-brand-700"
                                  : "bg-white/70 text-brand-400",
                            )}
                          >
                            {item.label}
                          </span>
                        );
                      })}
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
                    onClick={() =>
                      void parse(
                        rangeMode === "file" ? 1 : pageStart,
                        rangeMode === "file" ? 9999 : pageEnd,
                      )
                    }
                    disabled={phase !== "idle"}
                    className="btn-primary w-full py-3"
                  >
                    {phase === "parsing" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        AI 正在解析本批
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        {CLOUDBASE_MODE
                          ? result
                            ? "重新解析整份 PDF"
                            : "开始 CloudBase 解析"
                          : result
                            ? "解析新的批次"
                            : "开始 AI 分批解析"}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                  <p className="mt-2 text-center text-[9px] text-gray-400">
                    {CLOUDBASE_MODE
                      ? "CloudBase 云存储 + 云函数 · 长文档自动转异步任务"
                      : "扫描版逐页渲染与识别 · 最多 30 页 · 例题自动标记为黄色"}
                  </p>
                </div>
              </div>
            )}

            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              className="hidden"
              onChange={(event) => {
                const next = event.target.files?.[0];
                if (next) addFile(next);
                event.target.value = "";
              }}
            />
          </div>
        </section>

        <section className="card flex min-h-[720px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="section-title">解析预览</h2>
                {result && (
                  <>
                    <span className="chip-green">
                      <BookOpen className="h-3 w-3" />
                      {counts.knowledge} 知识点
                    </span>
                    <span className="chip border-amber-200 bg-amber-50 text-amber-700">
                      <Lightbulb className="h-3 w-3" />
                      {counts.examples} 例题
                    </span>
                    {result.totalPages && (
                      <span className="chip">
                        第 {result.pageStart}–{result.pageEnd} /{" "}
                        {result.totalPages} 页
                      </span>
                    )}
                  </>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-gray-400">
                {imported
                  ? `已自动存入「${autoSavedName}」`
                  : "解析完成后自动写入当前图谱"}
              </p>
            </div>
          </div>

          {!result ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-300 shadow-card">
                <Network className="h-8 w-8" />
                <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white">
                  <Sparkles className="h-3 w-3" />
                </span>
              </div>
              <h3 className="mt-5 text-base font-semibold text-gray-800">
                等待课件解析
              </h3>
              <p className="mt-1.5 max-w-sm text-[11px] leading-relaxed text-gray-500">
                AI 生成的图谱中，普通知识点为白/绿色节点，例题为醒目的黄色节点。
              </p>
              <div className="mt-5 flex items-center gap-3 text-[9px] text-gray-500">
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-md border border-brand-200 bg-brand-50" />
                  知识点
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-md border border-amber-300 bg-amber-100" />
                  例题
                </span>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {result.scanned && (
                <div className="flex flex-wrap items-center gap-2 border-b border-blue-100 bg-blue-50 px-4 py-2 text-[9px] text-blue-800">
                  <ScanLine className="h-3 w-3" />
                  扫描版 PDF · 已逐页视觉识别
                  {result.pages ? ` · 共 ${result.pages} 页` : ""}
                  {result.hasMore ? " · 可继续下一批" : ""}
                </div>
              )}
              {result.warnings && result.warnings.length > 0 && (
                <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-[9px] leading-relaxed text-amber-800">
                  {result.warnings.slice(0, 3).join("；")}
                </div>
              )}
              {result.truncated && !result.scanned && (
                <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2 text-[9px] text-amber-800">
                  <XCircle className="h-3 w-3" />
                  课件较长，仅解析前 {CLOUDBASE_MODE ? "16,000" : "30,000"} 字。
                </div>
              )}
              <div className="h-[430px] min-h-0">
                <GraphTree
                  nodes={result.nodes}
                  selectedId={previewSelectedId}
                  graphId="courseware-preview"
                  onSelect={(node) => setPreviewSelectedId(node.id)}
                  expandDepth={4}
                />
              </div>
              <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="max-w-[320px] truncate text-[9px] text-gray-400">
                      {file?.name} · {result.model} · 本批{" "}
                      {result.batchNodeCount ?? 0} 个节点
                    </p>
                    <p className="mt-0.5 text-[9px] text-gray-400">
                      {result.hasMore
                        ? `下一批：第 ${result.nextPageStart}–${result.nextPageEnd} 页`
                        : "已到文件末尾，全部页面处理完成"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {imported ? (
                      <button
                        type="button"
                        onClick={onGoKnowledge}
                        className="btn-secondary text-[10px]"
                      >
                        <Check className="h-3 w-3 text-brand-600" />
                        去知识树查看
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={confirmImport}
                        disabled={!activeGraph || phase !== "idle"}
                        className="btn-secondary text-[10px]"
                      >
                        {phase === "importing" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Layers3 className="h-3.5 w-3.5" />
                        )}
                        写入「{activeGraph?.name ?? "未选择图谱"}」
                      </button>
                    )}

                    {result.hasMore ? (
                      <button
                        type="button"
                        onClick={() =>
                          void parse(
                            result.nextPageStart ?? (result.pageEnd ?? 0) + 1,
                            result.nextPageEnd ?? (result.pageEnd ?? 0) + 30,
                            true,
                          )
                        }
                        disabled={phase !== "idle"}
                        className="btn-primary text-[10px] shadow-sm"
                      >
                        {phase === "parsing" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" />
                        )}
                        ⏭️ 继续提取下一批
                      </button>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-semibold text-emerald-700">
                        ✓ 全部页面已处理
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
