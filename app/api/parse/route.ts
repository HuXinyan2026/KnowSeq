import { NextRequest } from "next/server";
import {
  ApiError,
  assertTextModel,
  cleanNodes,
  errorResponse,
  getSettingsFromHeaders,
  mergeNodeCollections,
} from "@/lib/server-utils";
import { chatCompletion, parseModelJson } from "@/lib/llm";
import {
  buildKnowledgePrompt,
  buildKnowledgeSystemPrompt,
} from "@/lib/prompts";
import { extractPdfText, normalizeExtractedText, renderPdfPages } from "@/lib/pdf";
import { bufferToDataUrl, ocrImagesWithVision } from "@/lib/vision";
import type {
  ApiSettings,
  ParseResult,
  ParsedSource,
  ProgressEvent,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// EdgeOne Cloud Functions 的单次执行上限是 120s（默认 30s），
// 这里与 edgeone.json 的 cloudFunctions.nodejs.maxDuration 保持一致。
export const maxDuration = 120;

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGES = 10;
// 120s 内最多串行处理 2 段，每段控制在 8000 字符，保证单段能在 50s 内返回。
const MAX_CHARS = 16_000;
const CHUNK_SIZE = 8_000;
const MAX_CHUNKS = 2;

function isPdfFile(file: File): boolean {
  return (
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  );
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)
  );
}

function splitForExtraction(text: string): {
  chunks: string[];
  truncated: boolean;
} {
  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < text.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(text.length, cursor + CHUNK_SIZE);
    if (end < text.length) {
      const slice = text.slice(cursor, end);
      const paragraph = slice.lastIndexOf("\n\n");
      const sentence = Math.max(
        slice.lastIndexOf("。"),
        slice.lastIndexOf("！"),
        slice.lastIndexOf("？"),
      );
      const line = slice.lastIndexOf("\n");
      const breakAt = Math.max(paragraph, sentence, line);
      if (breakAt > CHUNK_SIZE * 0.55) {
        end = cursor + breakAt + 1;
      }
    }

    const chunk = text.slice(cursor, end).trim();
    if (chunk) chunks.push(chunk);
    cursor = end;
  }

  return { chunks, truncated: cursor < text.length };
}

async function extractKnowledge(
  settings: ApiSettings,
  text: string,
  send: (event: ProgressEvent) => void,
): Promise<{ nodes: ParseResult["nodes"]; truncated: boolean }> {
  const combined = text.slice(0, MAX_CHARS);
  const { chunks, truncated } = splitForExtraction(combined);
  if (chunks.length === 0) {
    throw new ApiError(
      "没有提取到可用于分析的文字。请检查资料是否清晰，或改用图片上传。",
      422,
      "NO_TEXT",
    );
  }

  const collections = [];
  for (let index = 0; index < chunks.length; index += 1) {
    send({
      type: "progress",
      progress: 52 + Math.round((index / chunks.length) * 34),
      message:
        chunks.length > 1
          ? `AI 正在梳理第 ${index + 1}/${chunks.length} 段知识结构`
          : "AI 正在梳理章节与知识点",
    });

    const raw = await chatCompletion({
      settings,
      messages: [
        { role: "system", content: buildKnowledgeSystemPrompt() },
        {
          role: "user",
          content: buildKnowledgePrompt(chunks[index], index + 1, chunks.length),
        },
      ],
      temperature: 0.1,
      maxTokens: 4000,
      timeoutMs: 50_000,
    });

    const parsed = parseModelJson(raw, "array");
    let nodeArray: unknown = parsed;
    if (!Array.isArray(nodeArray)) {
      const record =
        nodeArray && typeof nodeArray === "object"
          ? (nodeArray as Record<string, unknown>)
          : {};
      nodeArray = record.nodes ?? record.data ?? record.knowledge_points;
    }

    const cleaned = cleanNodes(nodeArray, 80);
    if (cleaned.length === 0) {
      throw new ApiError(
        "模型没有提取到知识点。请换一份文字更完整的资料，或重试。",
        502,
        "EMPTY_KNOWLEDGE",
      );
    }
    collections.push(cleaned);
  }

  const nodes = mergeNodeCollections(collections, 220);
  if (nodes.length === 0) {
    throw new ApiError(
      "模型返回的知识点为空，请重试。",
      502,
      "EMPTY_KNOWLEDGE",
    );
  }

  return { nodes, truncated };
}

export async function POST(request: NextRequest) {
  let settings: ApiSettings;
  try {
    settings = getSettingsFromHeaders(request.headers);
    assertTextModel(settings);
  } catch (error) {
    return errorResponse(error);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(
      new ApiError(
        "无法读取上传内容。PDF 最大 50MB，请确认文件没有损坏后重试。",
        400,
        "BAD_FORM_DATA",
      ),
    );
  }

  const files = form
    .getAll("files")
    .filter((item): item is File => item instanceof File && item.size > 0);

  if (files.length === 0) {
    return errorResponse(
      new ApiError("请先选择至少一张图片或一个 PDF。", 400, "NO_FILES"),
    );
  }

  const pdfCount = files.filter(isPdfFile).length;
  const imageCount = files.filter(isImageFile).length;

  if (pdfCount + imageCount !== files.length) {
    return errorResponse(
      new ApiError(
        "仅支持 JPG、PNG、WebP、GIF、BMP 图片或 PDF 文件。",
        400,
        "UNSUPPORTED_FILE",
      ),
    );
  }
  if (pdfCount > 1 || (pdfCount === 1 && files.length > 1)) {
    return errorResponse(
      new ApiError(
        "PDF 一次只能上传 1 个；如需批量上传，请使用图片（最多 10 张）。",
        400,
        "PDF_COUNT",
      ),
    );
  }
  if (imageCount > MAX_IMAGES) {
    return errorResponse(
      new ApiError(`图片最多上传 ${MAX_IMAGES} 张。`, 400, "TOO_MANY_IMAGES"),
    );
  }
  for (const file of files) {
    const limit = isPdfFile(file) ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
    if (file.size > limit) {
      return errorResponse(
        new ApiError(
          `「${file.name}」超过了 ${
            isPdfFile(file) ? "50MB" : "15MB"
          } 的大小限制。`,
          413,
          "FILE_TOO_LARGE",
        ),
      );
    }
  }

  let ocrTexts: string[] = [];
  const ocrTextsRaw = form.get("ocrTexts");
  if (typeof ocrTextsRaw === "string" && ocrTextsRaw.trim()) {
    try {
      const parsed = JSON.parse(ocrTextsRaw);
      if (Array.isArray(parsed)) {
        ocrTexts = parsed.map((item) =>
          typeof item === "string" ? item : "",
        );
      }
    } catch {
      ocrTexts = [];
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;

      const send = (event: ProgressEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };

      try {
        send({ type: "progress", progress: 3, message: "正在接收资料" });

        const sources: ParsedSource[] = [];
        const textParts: string[] = [];

        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          const fileName = file.name || `资料 ${index + 1}`;
          const baseProgress = 8 + Math.round((index / files.length) * 34);

          send({
            type: "progress",
            progress: baseProgress,
            message:
              files.length > 1
                ? `正在读取第 ${index + 1}/${files.length} 个文件：${fileName}`
                : `正在读取：${fileName}`,
          });

          const buffer = Buffer.from(await file.arrayBuffer());

          if (isPdfFile(file)) {
            send({
              type: "progress",
              progress: baseProgress + 6,
              message: "正在提取 PDF 文字层",
            });

            const extracted = await extractPdfText(buffer);
            let text = normalizeExtractedText(extracted.text);
            let method: ParsedSource["method"] = "pdf-text";
            let note =
              extracted.pages > 0 ? `共 ${extracted.pages} 页` : undefined;

            if (text.length < 40) {
              send({
                type: "progress",
                progress: baseProgress + 10,
                message: "PDF 没有文字层，正在渲染页面供视觉模型识别",
              });

              if (!settings.visionModel) {
                throw new ApiError(
                  "这个 PDF 很可能是扫描版，无法提取文字层。请在设置中填写支持图片输入的多模态模型（如 qwen-vl-max、gpt-4o-mini），或把页面截图后以图片上传。",
                  422,
                  "SCANNED_PDF_NO_VISION",
                );
              }

              const rendered = await renderPdfPages(buffer, 6);
              if (rendered.pages.length === 0) {
                throw new ApiError(
                  "PDF 页面渲染失败，请尝试把页面截图后以图片上传。",
                  422,
                  "PDF_RENDER_FAILED",
                );
              }

              send({
                type: "progress",
                progress: baseProgress + 16,
                message: "正在用视觉模型识别扫描页文字",
              });

              const visionText = await ocrImagesWithVision(
                settings,
                rendered.pages.map((dataUrl, pageIndex) => ({
                  dataUrl,
                  name: `${fileName} 第 ${pageIndex + 1} 页`,
                })),
              );

              text = normalizeExtractedText(visionText);
              method = "vision-ocr";
              note = rendered.truncated
                ? `扫描版，仅识别前 ${rendered.pages.length}/${rendered.totalPages} 页`
                : `扫描版，视觉识别 ${rendered.pages.length} 页`;

              if (text.length < 10) {
                throw new ApiError(
                  "视觉模型没有从扫描页中识别出文字。请上传更清晰的截图。",
                  422,
                  "PDF_VISION_EMPTY",
                );
              }
            }

            sources.push({
              fileName,
              kind: "pdf",
              chars: text.length,
              method,
              note,
            });
            textParts.push(`【文件：${fileName}】\n${text}`);
          } else {
            let text = (ocrTexts[index] || "").trim().slice(0, 24_000);
            let method: ParsedSource["method"] = "client-ocr";

            if (text.length < 5) {
              send({
                type: "progress",
                progress: baseProgress + 8,
                message: "浏览器 OCR 未取到文字，尝试使用视觉模型",
              });

              if (!settings.visionModel) {
                throw new ApiError(
                  `图片「${fileName}」没有识别到文字。请换一张更清晰、文字更完整的图片，或在设置中配置视觉模型。`,
                  422,
                  "IMAGE_OCR_EMPTY",
                );
              }

              const dataUrl = bufferToDataUrl(
                buffer,
                file.type || "image/jpeg",
              );
              text = normalizeExtractedText(
                await ocrImagesWithVision(settings, [
                  { dataUrl, name: fileName },
                ]),
              ).slice(0, 24_000);
              method = "vision-ocr";

              if (text.length < 5) {
                throw new ApiError(
                  `图片「${fileName}」没有识别到文字，请上传更清晰的图片。`,
                  422,
                  "IMAGE_VISION_EMPTY",
                );
              }
            }

            sources.push({
              fileName,
              kind: "image",
              chars: text.length,
              method,
            });
            textParts.push(`【图片：${fileName}】\n${text}`);
          }
        }

        const combinedText = normalizeExtractedText(textParts.join("\n\n"));
        if (combinedText.length < 20) {
          throw new ApiError(
            "资料中的文字太少，无法提取知识结构。请上传内容更完整的学习资料。",
            422,
            "TEXT_TOO_SHORT",
          );
        }

        const { nodes, truncated } = await extractKnowledge(
          settings,
          combinedText,
          send,
        );

        const result: ParseResult = {
          nodes,
          sources,
          model: settings.textModel,
          truncated,
        };

        send({
          type: "progress",
          progress: 94,
          message: "正在整理知识树",
        });
        send({ type: "result", progress: 100, data: result });
      } catch (error) {
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError(
                error instanceof Error
                  ? error.message
                  : "解析失败，请稍后重试。",
                500,
              );
        send({
          type: "error",
          error: apiError.message,
          code: apiError.code,
        });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          // The browser may have already disconnected.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
    },
  });
}
