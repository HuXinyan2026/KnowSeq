"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Crop,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Info,
  Loader2,
  Merge,
  Plus,
  RotateCw,
  ScanLine,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { KnowledgeEditor } from "@/components/KnowledgeEditor";
import { Modal } from "@/components/Modal";
import {
  aiHeaders,
  cn,
  formatBytes,
  isImage,
  isPdf,
  uid,
} from "@/lib/client-utils";
import { recognizeImages } from "@/lib/ocr-client";
import { CLOUDBASE_MODE, workspaceWithCloudBase } from "@/lib/cloudbase";
import { applyKnowledgeMerge, normalizeNameKey } from "@/lib/tree";
import type {
  ApiSettings,
  KnowledgeNode,
  ParseResult,
  ParsedSource,
  ProgressEvent,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

interface UploadItem {
  id: string;
  file: File;
  previewUrl: string;
  kind: "image" | "pdf";
}

const METHOD_LABELS: Record<ParsedSource["method"], string> = {
  "pdf-text": "PDF 文字层",
  "client-ocr": "浏览器 OCR",
  "vision-ocr": "视觉模型识别",
  "pptx-text": "PPTX 文字",
};

export function WorkspaceView({
  settings,
  knowledge,
  graphName,
  onKnowledgeChange,
  onOpenSettings,
  notify,
}: {
  settings: ApiSettings;
  knowledge: KnowledgeNode[];
  graphName?: string;
  onKnowledgeChange: (nodes: KnowledgeNode[]) => void;
  onOpenSettings: () => void;
  notify: Notify;
}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [previewItem, setPreviewItem] = useState<UploadItem | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("等待上传资料");
  const [error, setError] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [baselineKeys, setBaselineKeys] = useState<Set<string>>(new Set());
  const [mergeIds, setMergeIds] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
    };
  }, []);

  const duplicateNodes = useMemo(() => {
    if (!result) return [];
    return result.nodes.filter((node) =>
      baselineKeys.has(normalizeNameKey(node.name)),
    );
  }, [result, baselineKeys]);

  const addFiles = useCallback(
    (incomingFiles: FileList | File[]) => {
      if (processing) return;
      const incoming = Array.from(incomingFiles);
      if (incoming.length === 0) return;

      if (items.some((item) => item.kind === "pdf")) {
        notify("info", "已有一个 PDF", "PDF 只能单独解析，请先移除当前文件。");
        return;
      }

      const incomingPdf = incoming.filter(isPdf);
      const incomingImages = incoming.filter(isImage);
      if (incomingPdf.length + incomingImages.length !== incoming.length) {
        notify("error", "文件格式不支持", "请选择图片或 PDF 文件。");
        return;
      }

      if (incomingPdf.length > 0) {
        if (incoming.length > 1 || items.length > 0) {
          notify(
            "error",
            "PDF 需要单独上传",
            "一次只能上传 1 个 PDF；多张图片可以一起上传。",
          );
          return;
        }
        const pdf = incomingPdf[0];
        if (pdf.size > 50 * 1024 * 1024) {
          notify("error", "PDF 太大了", "单个 PDF 最大 50MB。");
          return;
        }
      }

      const existingImages = items.filter((item) => item.kind === "image").length;
      if (existingImages + incomingImages.length > 10) {
        notify("error", "图片数量超限", "最多上传 10 张图片。");
        return;
      }

      const tooLarge = incomingImages.find(
        (file) => file.size > 15 * 1024 * 1024,
      );
      if (tooLarge) {
        notify(
          "error",
          "图片太大了",
          `「${tooLarge.name}」超过 15MB，请压缩后再上传。`,
        );
        return;
      }

      const next = incoming.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        urlsRef.current.add(previewUrl);
        return {
          id: uid("file"),
          file,
          previewUrl,
          kind: isPdf(file) ? ("pdf" as const) : ("image" as const),
        };
      });

      setItems((current) => [...current, ...next]);
      setResult(null);
      setSaved(false);
      setError("");
      setProgress(0);
      setStage("等待开始解析");
    },
    [items, notify, processing],
  );

  const removeItem = (id: string) => {
    if (processing) return;
    setItems((current) => {
      const target = current.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        urlsRef.current.delete(target.previewUrl);
      }
      return current.filter((item) => item.id !== id);
    });
    if (previewItem?.id === id) setPreviewItem(null);
    setResult(null);
    setSaved(false);
  };

  const clearItems = () => {
    if (processing) return;
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
      urlsRef.current.delete(item.previewUrl);
    }
    setItems([]);
    setPreviewItem(null);
    setResult(null);
    setSaved(false);
    setError("");
    setProgress(0);
    setStage("等待上传资料");
  };

  const applyParsed = (payload: ParseResult) => {
    setProgress(100);
    setStage("知识树生成完成");
    setResult(payload);

    const existingKeys = new Set(
      knowledge.map((node) => normalizeNameKey(node.name)),
    );
    setBaselineKeys(existingKeys);
    const duplicates = payload.nodes.filter((node) =>
      existingKeys.has(normalizeNameKey(node.name)),
    );
    setMergeIds(new Set(duplicates.map((node) => node.id)));

    if (duplicates.length > 0) {
      notify(
        "warning",
        `发现 ${duplicates.length} 个重名知识点`,
        "请在右侧勾选要合并到已有知识树的节点。",
      );
    } else {
      notify(
        "success",
        "解析完成",
        `已提取 ${payload.nodes.length} 个章节与知识点。`,
      );
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (processing) return;
    addFiles(event.dataTransfer.files);
  };

  const startParse = async () => {
    if (processing) return;
    if (!graphName) {
      notify(
        "warning",
        "先创建知识图谱",
        "请在左侧新建科目和图谱，再解析资料，解析结果才能保存。",
      );
      return;
    }
    if (items.length === 0) {
      notify("warning", "还没有资料", "请先上传图片或 PDF。");
      return;
    }
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "解析资料会调用你选择的模型。");
      onOpenSettings();
      return;
    }

    setProcessing(true);
    setResult(null);
    setSaved(false);
    setError("");
    setProgress(2);
    setStage("准备资料");

    const ocrTexts = items.map(() => "");
    const imageIndexes = items
      .map((item, index) => (item.kind === "image" ? index : -1))
      .filter((index) => index >= 0);

    try {
      if (imageIndexes.length > 0) {
        setStage("正在用浏览器 OCR 识别图片文字");
        const { results, error: ocrError } = await recognizeImages(
          imageIndexes.map((index) => items[index].file),
          (ocr) => {
            setProgress(Math.min(32, Math.round(ocr.overall * 32)));
            setStage(ocr.status);
          },
        );

        results.forEach((ocrResult, index) => {
          ocrTexts[imageIndexes[index]] = ocrResult.text;
        });

        if (ocrError) {
          notify(
            "warning",
            "浏览器 OCR 未完成",
            "将尝试交由服务端视觉模型识别；若未配置视觉模型，解析可能失败。",
          );
        }
      }

      setProgress((current) => Math.max(current, 34));
      setStage("正在上传资料并提取文本");

      if (CLOUDBASE_MODE) {
        const payload = await workspaceWithCloudBase(
          items.map((item) => item.file),
          ocrTexts,
          (event) => {
            setProgress((current) =>
              Math.max(current, event.progress),
            );
            setStage(event.message);
          },
        );
        applyParsed(payload);
        return;
      }

      const form = new FormData();
      for (const item of items) form.append("files", item.file);
      form.append("ocrTexts", JSON.stringify(ocrTexts));

      const response = await fetch("/api/parse", {
        method: "POST",
        headers: aiHeaders(settings),
        body: form,
      });

      if (!response.ok) {
        const message = await response
          .json()
          .then((data: { error?: string }) => data.error)
          .catch(() => null);
        throw new Error(
          message || `解析请求失败（HTTP ${response.status}）`,
        );
      }
      if (!response.body) {
        throw new Error("浏览器无法读取解析进度，请更换浏览器后重试。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const parseState: { result: ParseResult | null } = { result: null };

      const handleEvent = (event: ProgressEvent) => {
        if (event.type === "progress") {
          const next = 34 + Math.round(((event.progress ?? 0) / 100) * 64);
          setProgress((current) => Math.max(current, Math.min(98, next)));
          if (event.message) setStage(event.message);
          return;
        }
        if (event.type === "result" && event.data) {
          parseState.result = event.data;
          return;
        }
        if (event.type === "error") {
          throw new Error(event.error || "解析失败");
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
          if (line) {
            handleEvent(JSON.parse(line) as ProgressEvent);
          }
          newlineIndex = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        handleEvent(JSON.parse(buffer.trim()) as ProgressEvent);
      }

      if (!parseState.result) {
        throw new Error("解析完成但没有收到知识树数据，请重试。");
      }

      applyParsed(parseState.result);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "解析失败，请稍后重试。";
      setError(message);
      setProgress(0);
      setStage("解析中断");
      notify("error", "解析失败", message);
    } finally {
      setProcessing(false);
    }
  };

  const toggleMerge = (id: string) => {
    setMergeIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (saved) setSaved(false);
  };

  const toggleAllDuplicates = () => {
    if (duplicateNodes.every((node) => mergeIds.has(node.id))) {
      setMergeIds(new Set());
    } else {
      setMergeIds(new Set(duplicateNodes.map((node) => node.id)));
    }
    if (saved) setSaved(false);
  };

  const handleEditorChange = (nodes: KnowledgeNode[]) => {
    if (!result) return;
    setResult({ ...result, nodes });
    if (saved) setSaved(false);
  };

  const saveToTree = () => {
    if (!result) return;
    const merged = applyKnowledgeMerge(knowledge, result.nodes, mergeIds);
    onKnowledgeChange(merged);
    setSaved(true);
    const newCount = merged.length - knowledge.length;
    notify(
      "success",
      "已保存到当前图谱",
      `新增 ${newCount} 个节点${
        mergeIds.size ? `，合并 ${mergeIds.size} 个重名节点` : ""
      }${graphName ? ` · ${graphName}` : ""}。`,
    );
  };

  const openDevFeature = (feature: string) => {
    notify("info", `${feature}功能开发中`, "当前版本已保留文件预览和真实解析能力。");
  };

  const hasPdf = items.some((item) => item.kind === "pdf");
  const selectedCount = duplicateNodes.filter((node) =>
    mergeIds.has(node.id),
  ).length;

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-6 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Workspace · 01
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
            把资料，变成你的知识树。
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-gray-500">
            上传课程 PDF 或课堂笔记照片。系统真实提取文字，再由大模型梳理章节、知识点与层级关系。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {graphName && (
            <span className="chip">
              <FolderTree className="h-3 w-3" />
              当前图谱：{graphName}
            </span>
          )}
          <span className="chip-green">
            <FileText className="h-3 w-3" /> PDF 文字层
          </span>
          <span className="chip">
            <ScanLine className="h-3 w-3" /> 浏览器 OCR
          </span>
          <span className="chip">
            <Sparkles className="h-3 w-3" /> LLM 结构化
          </span>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        {/* Upload column */}
        <section className="card flex min-h-[680px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3.5">
            <div>
              <h2 className="section-title">学习资料</h2>
              <p className="mt-0.5 text-[11px] text-gray-400">
                {items.length
                  ? hasPdf
                    ? "1 个 PDF"
                    : `${items.length} / 10 张图片`
                  : "支持图片或 PDF"}
              </p>
            </div>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearItems}
                disabled={processing}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-gray-400 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-4 p-4">
            {items.length === 0 ? (
              <div
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={(event) => {
                  event.preventDefault();
                  if (event.currentTarget === event.target) setDragActive(false);
                }}
                onDrop={handleDrop}
                className={cn(
                  "group relative flex min-h-[330px] flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition-all",
                  dragActive
                    ? "border-brand-400 bg-brand-50/80"
                    : "border-gray-200 bg-gray-50/50 hover:border-brand-300 hover:bg-brand-50/30",
                )}
                onClick={() => {
                  if (!processing) inputRef.current?.click();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    if (!processing) inputRef.current?.click();
                  }
                }}
              >
                <div className="dot-paper pointer-events-none absolute inset-0 opacity-35" />
                <div className="relative">
                  <div className="absolute -inset-5 rounded-full bg-brand-200/40 blur-2xl transition group-hover:bg-brand-300/50" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
                    <UploadCloud className="h-7 w-7" />
                  </div>
                </div>
                <p className="relative mt-5 text-[15px] font-semibold text-gray-800">
                  {dragActive ? "松手即可添加资料" : "拖拽文件到这里，或点击选择"}
                </p>
                <p className="relative mt-1.5 text-xs leading-relaxed text-gray-500">
                  最多 10 张图片（JPG / PNG / WebP），
                  <br className="sm:hidden" />
                  或 1 个 PDF（最大 50MB）
                </p>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!processing) inputRef.current?.click();
                  }}
                  className="btn-primary relative mt-5 px-5 py-2 text-xs"
                >
                  <Plus className="h-4 w-4" />
                  选择文件
                </button>
                <p className="relative mt-3 text-[10px] text-gray-400">
                  文件只发送到你本机运行的 Next.js 服务
                </p>
              </div>
            ) : (
              <>
                <div
                  onDragEnter={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={cn(
                    "grid gap-2.5 rounded-2xl border-2 border-dashed p-2.5 transition",
                    dragActive
                      ? "border-brand-400 bg-brand-50/60"
                      : "border-transparent",
                    hasPdf ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3",
                  )}
                >
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className={cn(
                        "group relative overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition hover:border-brand-300 hover:shadow-card",
                        item.kind === "pdf" ? "min-h-[190px]" : "aspect-[4/3]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        className="absolute inset-0 z-0 h-full w-full"
                        aria-label={`预览 ${item.file.name}`}
                      >
                        {item.kind === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-gray-50 to-white px-4">
                            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-500">
                              <FileText className="h-6 w-6" />
                            </span>
                            <span className="line-clamp-2 text-center text-xs font-semibold text-gray-700">
                              {item.file.name}
                            </span>
                            <span className="text-[10px] text-gray-400">
                              PDF · {formatBytes(item.file.size)} · 点击预览
                            </span>
                          </div>
                        )}
                      </button>

                      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between bg-gradient-to-b from-gray-950/55 to-transparent p-2 opacity-0 transition group-hover:opacity-100">
                        <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-semibold text-gray-600 backdrop-blur">
                          {item.kind === "pdf" ? "PDF" : "IMAGE"}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="pointer-events-auto rounded-md bg-white/90 p-1 text-gray-600 backdrop-blur transition hover:bg-white hover:text-rose-600"
                          aria-label="移除文件"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-1 bg-gradient-to-t from-gray-950/65 to-transparent p-1.5 pt-5 opacity-0 transition group-hover:opacity-100">
                        <span className="max-w-[55%] truncate pl-1 text-[9px] font-medium text-white/90">
                          {formatBytes(item.file.size)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => openDevFeature("旋转")}
                            className="pointer-events-auto rounded-md bg-white/15 p-1 text-white backdrop-blur transition hover:bg-white/30"
                            aria-label="旋转图片"
                            title="旋转（开发中）"
                          >
                            <RotateCw className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDevFeature("裁剪")}
                            className="pointer-events-auto rounded-md bg-white/15 p-1 text-white backdrop-blur transition hover:bg-white/30"
                            aria-label="裁剪图片"
                            title="裁剪（开发中）"
                          >
                            <Crop className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}

                  {!hasPdf && items.length < 10 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!processing) inputRef.current?.click();
                      }}
                      disabled={processing}
                      className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/40 text-gray-400 transition hover:border-brand-300 hover:bg-brand-50/30 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-5 w-5" />
                      <span className="text-[10px] font-medium">继续添加</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2 text-[11px] text-gray-500">
                  <Info className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  图片会先在浏览器内 OCR，再把文字交给模型；不会上传到第三方 OCR 服务。
                </div>
              </>
            )}

            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,application/pdf,.pdf"
              multiple={!hasPdf}
              className="hidden"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = "";
              }}
            />

            {processing && (
              <div className="rounded-xl border border-brand-100 bg-brand-50/70 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-600" />
                    <p className="truncate text-xs font-medium text-brand-900">
                      {stage}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-brand-700">
                    {progress}%
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-brand-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-400 via-brand-500 to-teal-500 transition-all duration-500"
                    style={{ width: `${Math.max(2, progress)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center gap-2 text-[10px] text-brand-700/70">
                  <span
                    className={cn(
                      "flex items-center gap-1",
                      progress >= 5 && "font-semibold text-brand-700",
                    )}
                  >
                    1 上传
                  </span>
                  <ArrowRight className="h-2.5 w-2.5" />
                  <span
                    className={cn(
                      "flex items-center gap-1",
                      progress >= 35 && "font-semibold text-brand-700",
                    )}
                  >
                    2 提取文字
                  </span>
                  <ArrowRight className="h-2.5 w-2.5" />
                  <span
                    className={cn(
                      "flex items-center gap-1",
                      progress >= 55 && "font-semibold text-brand-700",
                    )}
                  >
                    3 AI 梳理
                  </span>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-rose-800">解析未完成</p>
                  <p className="mt-0.5 break-words text-[11px] leading-relaxed text-rose-700">
                    {error}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-auto space-y-2.5">
              <button
                type="button"
                onClick={startParse}
                disabled={processing || items.length === 0}
                className="btn-primary w-full py-3"
              >
                {processing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在解析，请勿关闭页面
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    开始解析
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              <p className="text-center text-[10px] leading-relaxed text-gray-400">
                解析会消耗你配置的模型额度 · 长文档仅分析前 16,000 字
              </p>
            </div>
          </div>
        </section>

        {/* Result column */}
        <section className="card flex min-h-[680px] flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="section-title">解析结果</h2>
                {result && (
                  <span className="chip-green">
                    <CheckCircle2 className="h-3 w-3" />
                    {result.nodes.length} 个节点
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-gray-400">
                {result
                  ? `由 ${result.model} 生成 · 可自由编辑后保存`
                  : "章节和知识点会在这里生成"}
              </p>
            </div>
            {result && (
              <button
                type="button"
                onClick={() => setResult(null)}
                className="text-[11px] font-medium text-gray-400 hover:text-gray-700"
              >
                收起
              </button>
            )}
          </div>

          {!result ? (
            <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-10 text-center">
              <div className="grid-paper pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(circle_at_center,black,transparent_72%)]" />
              <div className="relative">
                <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-200/30 blur-3xl" />
                <div className="relative mx-auto h-40 w-52">
                  <div className="absolute left-2 top-8 h-24 w-40 -rotate-6 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
                    <div className="h-1.5 w-16 rounded bg-gray-200" />
                    <div className="mt-2 h-1.5 w-24 rounded bg-gray-100" />
                    <div className="mt-1.5 h-1.5 w-20 rounded bg-gray-100" />
                  </div>
                  <div className="absolute right-0 top-3 h-28 w-44 rotate-3 rounded-xl border border-brand-100 bg-white p-3 shadow-card">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-brand-400" />
                      <div className="h-1.5 w-20 rounded bg-brand-200" />
                    </div>
                    <div className="mt-2.5 space-y-2 border-l border-brand-100 pl-2.5">
                      {[28, 20, 24, 16].map((width, index) => (
                        <div key={index} className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              index === 0 ? "bg-brand-400" : "bg-gray-300",
                            )}
                          />
                          <div
                            className="h-1.5 rounded bg-gray-100"
                            style={{ width }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="absolute bottom-0 left-1/2 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-lift">
                    <Sparkles className="h-5 w-5" />
                  </div>
                </div>
              </div>
              <h3 className="relative mt-5 text-base font-semibold text-gray-800">
                等待你的第一份资料
              </h3>
              <p className="relative mt-1.5 max-w-sm text-xs leading-relaxed text-gray-500">
                上传资料并点击「开始解析」。系统会真实读取文件内容，不会使用任何示例数据。
              </p>
              <div className="relative mt-6 grid w-full max-w-md grid-cols-3 gap-2">
                {[
                  { step: "01", label: "提取原文", icon: ScanLine },
                  { step: "02", label: "AI 分章节", icon: Sparkles },
                  { step: "03", label: "编辑保存", icon: FolderTree },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.step}
                      className="rounded-xl border border-gray-100 bg-white/80 px-2 py-3 shadow-sm backdrop-blur"
                    >
                      <div className="flex items-center justify-center gap-1 text-[9px] font-bold tracking-widest text-brand-600">
                        {item.step}
                        <Icon className="h-3 w-3" />
                      </div>
                      <p className="mt-1 text-[11px] font-medium text-gray-500">
                        {item.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-50 px-4 py-2.5">
                {result.sources.map((source) => (
                  <span
                    key={`${source.fileName}-${source.method}`}
                    className="chip max-w-full"
                    title={source.fileName}
                  >
                    {source.kind === "pdf" ? (
                      <FileText className="h-3 w-3" />
                    ) : (
                      <ImageIcon className="h-3 w-3" />
                    )}
                    <span className="max-w-[150px] truncate">
                      {source.fileName}
                    </span>
                    <span className="text-brand-700">
                      {METHOD_LABELS[source.method]}
                    </span>
                  </span>
                ))}
                {result.truncated && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-700">
                    <AlertTriangle className="h-3 w-3" />
                    长文档已截取前 16,000 字
                  </span>
                )}
              </div>

              {duplicateNodes.length > 0 && !saved && (
                <div className="border-b border-amber-100 bg-amber-50/80 px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-amber-900">
                          检测到 {duplicateNodes.length} 个知识点与已有知识树重名
                        </p>
                        <button
                          type="button"
                          onClick={toggleAllDuplicates}
                          className="text-[10px] font-semibold text-amber-700 underline underline-offset-2 hover:text-amber-900"
                        >
                          {selectedCount === duplicateNodes.length
                            ? "取消全选"
                            : "全选合并"}
                        </button>
                      </div>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-amber-700/80">
                        勾选后，保存时会合并到已有节点，不再重复创建。已选{" "}
                        {selectedCount} 个。
                      </p>
                      <div className="mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
                        {duplicateNodes.map((node) => (
                          <label
                            key={node.id}
                            className={cn(
                              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] transition",
                              mergeIds.has(node.id)
                                ? "border-amber-300 bg-white text-amber-900"
                                : "border-amber-200/60 bg-amber-100/40 text-amber-700",
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={mergeIds.has(node.id)}
                              onChange={() => toggleMerge(node.id)}
                              className="h-3 w-3 rounded border-amber-300 accent-amber-600"
                            />
                            <span className="max-w-[160px] truncate">
                              {node.name}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {saved && (
                <div className="flex items-center gap-2 border-b border-brand-100 bg-brand-50 px-4 py-2.5 text-[11px] text-brand-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  已保存到图谱
                  {mergeIds.size > 0 && ` · 合并 ${mergeIds.size} 个重名节点`}
                </div>
              )}

              <KnowledgeEditor
                nodes={result.nodes}
                onChange={handleEditorChange}
                duplicateIds={
                  new Set(duplicateNodes.map((node) => node.id))
                }
              />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50/70 px-4 py-3">
                <p className="text-[10px] text-gray-400">
                  保存后可在「知识树」中查看 AI 讲解
                </p>
                <button
                  type="button"
                  onClick={saveToTree}
                  disabled={saved}
                  className={cn(
                    "btn text-xs",
                    saved
                      ? "cursor-default bg-gray-100 text-gray-400"
                      : "btn-primary",
                  )}
                >
                  {saved ? (
                    <>
                      <Check className="h-4 w-4" />
                      已保存
                    </>
                  ) : (
                    <>
                      <Merge className="h-4 w-4" />
                      保存到当前图谱
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title={previewItem?.file.name}
        description={
          previewItem
            ? `${previewItem.kind === "pdf" ? "PDF" : "图片"} · ${formatBytes(
                previewItem.file.size,
              )}`
            : undefined
        }
        className="max-w-5xl"
      >
        <div className="bg-gray-950/95 p-3 sm:p-5">
          <div className="flex min-h-[50vh] items-center justify-center overflow-hidden rounded-xl bg-gray-900">
            {previewItem?.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewItem.previewUrl}
                alt={previewItem.file.name}
                className="max-h-[72vh] max-w-full object-contain"
              />
            ) : previewItem ? (
              <iframe
                src={previewItem.previewUrl}
                title={previewItem.file.name}
                className="h-[72vh] w-full bg-white"
              />
            ) : null}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-[11px] text-gray-400">
            PDF 由浏览器内置阅读器渲染，可滚动查看全部页面。
          </p>
          <button
            type="button"
            onClick={() => setPreviewItem(null)}
            className="btn-secondary text-xs"
          >
            关闭预览
          </button>
        </div>
      </Modal>
    </div>
  );
}
