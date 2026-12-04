import { NextRequest } from "next/server";
import {
  ApiError,
  assertTextModel,
  assertVisionModel,
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import { chatCompletion, parseModelJson, toRecord } from "@/lib/llm";
import {
  buildBatchScannedPagePrompt,
  buildBatchSystemPrompt,
  buildBatchTextPrompt,
} from "@/lib/prompts";
import {
  extractPdfText,
  extractPdfTextPages,
  normalizeExtractedText,
  renderPdfPages,
} from "@/lib/pdf";
import { extractPptxText } from "@/lib/pptx";
import {
  mergeBatchIntoTree,
  mergeBatchRecordSets,
  parseBatchRecords,
  type BatchNodeRecord,
} from "@/lib/batch";
import type {
  ApiSettings,
  CoursewareParseResult,
  CoursewareProgressEvent,
  KnowledgeNode,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BATCH_PAGES = 30;
const MAX_TEXT = 30_000;

function isPdfFile(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function isPptxFile(file: File) {
  return (
    file.type ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    /\.pptx$/i.test(file.name)
  );
}

function numberOr(value: FormDataEntryValue | null, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : fallback;
}

function existingNodesFromForm(value: FormDataEntryValue | null): KnowledgeNode[] {
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (node): node is KnowledgeNode =>
          Boolean(node) &&
          typeof node === "object" &&
          typeof (node as KnowledgeNode).id === "string" &&
          typeof (node as KnowledgeNode).name === "string",
      )
      .slice(0, 400);
  } catch {
    return [];
  }
}

function rawToRecords(raw: string): BatchNodeRecord[] {
  const parsed = parseModelJson(raw, "array");
  let array: unknown = parsed;
  if (!Array.isArray(array)) {
    const record = toRecord(parsed);
    array = record.nodes ?? record.data ?? record.items;
  }
  return parseBatchRecords(array);
}

async function extractTextBatch(
  settings: ApiSettings,
  text: string,
  pageStart: number,
  pageEnd: number,
): Promise<BatchNodeRecord[]> {
  const raw = await chatCompletion({
    settings,
    messages: [
      { role: "system", content: buildBatchSystemPrompt() },
      {
        role: "user",
        content: buildBatchTextPrompt(text, pageStart, pageEnd),
      },
    ],
    temperature: 0.1,
    maxTokens: 7000,
    timeoutMs: 180_000,
  });
  return rawToRecords(raw);
}

async function extractVisionBatch(
  settings: ApiSettings,
  dataUrl: string,
  pageNumber: number,
  pageStart: number,
  pageEnd: number,
): Promise<BatchNodeRecord[]> {
  assertVisionModel(settings);
  const raw = await chatCompletion({
    settings,
    model: settings.visionModel,
    messages: [
      { role: "system", content: buildBatchSystemPrompt() },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: buildBatchScannedPagePrompt(pageNumber, pageStart, pageEnd),
          },
          {
            type: "image_url",
            image_url: { url: dataUrl, detail: "high" },
          },
        ],
      },
    ],
    temperature: 0.1,
    maxTokens: 7000,
    timeoutMs: 180_000,
  });
  return rawToRecords(raw);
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
      new ApiError("无法读取上传文件，请确认文件没有损坏。", 400),
    );
  }

  const fileValue = form.get("file");
  if (!(fileValue instanceof File) || fileValue.size === 0) {
    return errorResponse(
      new ApiError("请选择一个 PDF 或 PPTX 文件。", 400, "NO_FILE"),
    );
  }
  const file = fileValue;
  if (file.size > MAX_FILE_BYTES) {
    return errorResponse(
      new ApiError("文件超过 50MB 限制。", 413, "FILE_TOO_LARGE"),
    );
  }
  if (!isPdfFile(file) && !isPptxFile(file)) {
    return errorResponse(
      new ApiError(
        "仅支持 PDF 或 PPTX。旧版 .ppt 请先另存为 PDF/PPTX。",
        400,
        "UNSUPPORTED_FILE",
      ),
    );
  }

  const requestedStart = Math.max(1, numberOr(form.get("pageStart"), 1));
  const requestedEnd = Math.max(
    requestedStart,
    numberOr(form.get("pageEnd"), requestedStart + 9),
  );
  const existingNodes = existingNodesFromForm(form.get("existingNodes"));

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const send = (event: CoursewareProgressEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };

      try {
        send({
          type: "progress",
          stage: "reading",
          progress: 3,
          message: `正在读取课件第 ${requestedStart}～${requestedEnd} 页…`,
        });

        const buffer = Buffer.from(await file.arrayBuffer());
        let totalPages = 0;
        let pageStart = requestedStart;
        let pageEnd = requestedEnd;
        let chars = 0;
        let scanned = false;
        let truncated = false;
        const warnings: string[] = [];
        let records: BatchNodeRecord[] = [];

        if (isPdfFile(file)) {
          send({
            type: "progress",
            stage: "reading",
            progress: 6,
            message: "正在检查 PDF 页数与文字层…",
          });
          const meta = await extractPdfText(buffer);
          totalPages = meta.pages;
          if (totalPages <= 0) {
            throw new ApiError("PDF 没有可读取的页面。", 422, "NO_PAGES");
          }
          pageStart = Math.min(requestedStart, totalPages);
          pageEnd = Math.min(
            Math.max(requestedEnd, pageStart),
            totalPages,
            pageStart + MAX_BATCH_PAGES - 1,
          );

          send({
            type: "progress",
            stage: "reading",
            progress: 10,
            page: pageStart,
            totalPages,
            message: `文档共 ${totalPages} 页，本批解析第 ${pageStart}～${pageEnd} 页…`,
          });

          const textPages = await extractPdfTextPages(buffer);
          const selectedText = normalizeExtractedText(
            textPages.pages
              .slice(pageStart - 1, pageEnd)
              .join("\n\n"),
          );
          chars = selectedText.length;

          if (selectedText.length >= 20) {
            const digest = selectedText.slice(0, MAX_TEXT);
            truncated = selectedText.length > MAX_TEXT;
            send({
              type: "progress",
              stage: "structuring",
              progress: 35,
              page: pageStart,
              totalPages,
              message: `已读取第 ${pageStart}～${pageEnd} 页文字，正在提取章节与知识点…`,
            });
            records = await extractTextBatch(
              settings,
              digest,
              pageStart,
              pageEnd,
            );
          } else {
            scanned = true;
            assertVisionModel(settings);
            send({
              type: "progress",
              stage: "rendering",
              progress: 12,
              page: pageStart,
              totalPages,
              message: `第 ${pageStart}～${pageEnd} 页没有文字层，开始逐页渲染…`,
            });

            const renderCount = pageEnd - pageStart + 1;
            const rendered = await renderPdfPages(
              buffer,
              renderCount,
              async (pageNumber, docTotal) => {
                send({
                  type: "progress",
                  stage: "rendering",
                  progress:
                    12 +
                    Math.round(
                      ((pageNumber - pageStart + 1) / renderCount) * 26,
                    ),
                  page: pageNumber,
                  totalPages: docTotal,
                  message: `正在渲染第 ${pageNumber}/${pageEnd} 页…`,
                });
                await new Promise((resolve) => setTimeout(resolve, 0));
              },
              pageStart,
            );

            if (rendered.pages.length === 0) {
              throw new ApiError(
                "PDF 页面渲染失败，请检查文件或换一份 PDF。",
                422,
                "PDF_RENDER_FAILED",
              );
            }

            for (let index = 0; index < rendered.pages.length; index += 1) {
              const actualPage = pageStart + index;
              send({
                type: "progress",
                stage: "vision",
                progress:
                  38 +
                  Math.round(
                    (index / Math.max(1, rendered.pages.length)) * 44,
                  ),
                page: actualPage,
                totalPages,
                message: `正在识别第 ${actualPage}/${pageEnd} 页，并提取层级、定义与公式…`,
              });

              try {
                const incoming = await extractVisionBatch(
                  settings,
                  rendered.pages[index],
                  actualPage,
                  pageStart,
                  pageEnd,
                );
                records = mergeBatchRecordSets(records, incoming);
                send({
                  type: "progress",
                  stage: "vision",
                  progress:
                    38 +
                    Math.round(
                      ((index + 1) / Math.max(1, rendered.pages.length)) * 44,
                    ),
                  page: actualPage,
                  totalPages,
                  message: `第 ${actualPage} 页完成，提取到 ${incoming.length} 个节点`,
                });
              } catch (pageError) {
                const message =
                  pageError instanceof Error
                    ? pageError.message
                    : "未知错误";
                warnings.push(
                  `第 ${actualPage} 页识别失败：${message.slice(0, 160)}`,
                );
                send({
                  type: "progress",
                  stage: "vision",
                  progress:
                    38 +
                    Math.round(
                      ((index + 1) / Math.max(1, rendered.pages.length)) * 44,
                    ),
                  page: actualPage,
                  totalPages,
                  message: `第 ${actualPage} 页失败，继续下一页…`,
                });
              }
            }
          }
        } else {
          send({
            type: "progress",
            stage: "reading",
            progress: 10,
            message: "正在提取 PPTX 文字…",
          });
          const extracted = await extractPptxText(buffer);
          totalPages = extracted.slides;
          if (totalPages <= 0) {
            throw new ApiError("PPTX 没有可读取的页面。", 422, "NO_PAGES");
          }
          pageStart = Math.min(requestedStart, totalPages);
          pageEnd = Math.min(
            Math.max(requestedEnd, pageStart),
            totalPages,
            pageStart + MAX_BATCH_PAGES - 1,
          );
          const slideText = normalizeExtractedText(
            extracted.slideTexts
              .slice(pageStart - 1, pageEnd)
              .join("\n\n"),
          );
          chars = slideText.length;
          if (slideText.length < 20) {
            throw new ApiError(
              "选中的 PPTX 页码没有足够文字。纯图片 PPT 请先另存为 PDF 并配置视觉模型。",
              422,
              "NO_TEXT",
            );
          }
          truncated = slideText.length > MAX_TEXT;
          send({
            type: "progress",
            stage: "structuring",
            progress: 35,
            page: pageStart,
            totalPages,
            message: `已读取第 ${pageStart}～${pageEnd} 页文字，正在提取章节结构…`,
          });
          records = await extractTextBatch(
            settings,
            slideText.slice(0, MAX_TEXT),
            pageStart,
            pageEnd,
          );
        }

        if (records.length === 0) {
          throw new ApiError(
            "AI 没有提取到任何知识点，请重试或换一个页码范围。",
            502,
            "EMPTY_COURSEWARE",
          );
        }

        send({
          type: "progress",
          stage: "merging",
          progress: 88,
          message: `正在将 ${records.length} 个批次节点与已有知识树智能合并…`,
        });

        const merged = mergeBatchIntoTree(existingNodes, records);
        if (merged.nodes.length === 0) {
          throw new ApiError("合并结果为空，请重试。", 502, "EMPTY_MERGE");
        }

        const hasMore = pageEnd < totalPages;
        const data: CoursewareParseResult = {
          nodes: merged.nodes,
          fileName: file.name,
          chars,
          truncated,
          model: scanned ? settings.visionModel : settings.textModel,
          pages: totalPages,
          scanned,
          warnings,
          pageStart,
          pageEnd,
          totalPages,
          hasMore,
          nextPageStart: hasMore ? pageEnd + 1 : undefined,
          nextPageEnd: hasMore
            ? Math.min(totalPages, pageEnd + MAX_BATCH_PAGES)
            : undefined,
          batchNodeCount: records.length,
        };

        send({
          type: "progress",
          stage: "saving",
          progress: 98,
          message: `本批完成：新增 ${merged.added} 个、合并 ${merged.matched} 个节点${
            hasMore ? "；可继续提取下一批" : ""
          }。`,
        });
        send({ type: "result", progress: 100, data });
      } catch (error) {
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError(
                error instanceof Error
                  ? error.message
                  : "课件解析失败，请重试。",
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
          // Client may already be disconnected.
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
