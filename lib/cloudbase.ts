"use client";

import type {
  Explanation,
  GradeItem,
  HomeworkGrade,
  ParseResult,
  PracticeQuestion,
} from "@/lib/types";

export interface CloudTreeNode {
  id: string;
  parent_id: string | null;
  name: string;
  level?: number;
  type?: "chapter" | "section" | "point";
  summary?: string;
  definition?: string;
  properties?: string[];
  theorems?: string[];
  formulas?: string[];
  examples?: Array<{
    id?: string;
    question?: string;
    answer?: string;
  }>;
}

export interface CloudTreeResult {
  title?: string;
  summary?: string;
  nodes: CloudTreeNode[];
  pages?: number;
  warning?: string;
  truncated?: boolean;
  originalChars?: number;
}

export interface CloudProgress {
  phase: "uploading" | "parsing" | "polling" | "done";
  progress: number;
  message: string;
}

const ENV_ID =
  process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID ||
  "late-gecko-d7g95fuete4927ecb";
const PARSE_URL = process.env.NEXT_PUBLIC_CLOUDBASE_PARSE_URL || "";
const TASK_URL = process.env.NEXT_PUBLIC_CLOUDBASE_TASK_URL || "";
const MAX_WAIT_MS = 10 * 60 * 1000;

export const CLOUDBASE_MODE = Boolean(PARSE_URL);

let appPromise: Promise<unknown> | null = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const cloudbase = (await import("@cloudbase/js-sdk")).default as unknown as {
        init(options: { env: string }): {
          auth(options: { persistence: string }): {
            getLoginState(): Promise<unknown>;
            anonymousAuthProvider(): { signIn(): Promise<unknown> };
          };
          uploadFile(options: {
            cloudPath: string;
            filePath: File;
          }): Promise<{ fileID?: string }>;
          getTempFileURL(options: {
            fileList: string[];
          }): Promise<{
            fileList?: Array<{
              tempFileURL?: string;
              download_url?: string;
            }>;
          }>;
        };
      };
      const app = cloudbase.init({ env: ENV_ID });
      const auth = app.auth({ persistence: "local" });
      try {
        const state = await auth.getLoginState();
        if (!state) {
          await auth.anonymousAuthProvider().signIn();
        }
      } catch (caught) {
        appPromise = null;
        const detail =
          caught instanceof Error ? caught.message : String(caught);
        throw new Error(
          `CloudBase 匿名登录未开启。请到云开发控制台 → 环境设置 → 登录授权，开启「匿名登录」后重试。原始错误：${detail.slice(
            0,
            160,
          )}`,
        );
      }
      return app;
    })();
  }
  return appPromise as Promise<{
    uploadFile(options: {
      cloudPath: string;
      filePath: File;
    }): Promise<{ fileID?: string }>;
    getTempFileURL(options: {
      fileList: string[];
    }): Promise<{
      fileList?: Array<{
        tempFileURL?: string;
        download_url?: string;
      }>;
    }>;
  }>;
}

async function getDownloadUrl(
  app: { getTempFileURL(options: { fileList: string[] }): Promise<{ fileList?: Array<{ tempFileURL?: string; download_url?: string }> }> },
  fileID: string,
) {
  try {
    const result = await app.getTempFileURL({ fileList: [fileID] });
    return (
      result.fileList?.[0]?.tempFileURL ||
      result.fileList?.[0]?.download_url ||
      ""
    );
  } catch {
    return "";
  }
}

async function upload(file: File, onProgress?: (event: CloudProgress) => void) {
  if (!file) throw new Error("请选择一个 PDF 文件");
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    throw new Error("CloudBase 解析当前只支持 PDF");
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("PDF 不能超过 25MB");
  }

  onProgress?.({
    phase: "uploading",
    progress: 8,
    message: "正在上传 PDF 到 CloudBase 云存储…",
  });

  const app = await getApp();
  const safeName = file.name.replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  const result = await app.uploadFile({
    cloudPath: `knowseq/uploads/${Date.now()}-${safeName}`,
    filePath: file,
  });
  if (!result.fileID) throw new Error("云存储没有返回 fileID");
  const downloadUrl = await getDownloadUrl(app, result.fileID);

  onProgress?.({
    phase: "uploading",
    progress: 30,
    message: "上传完成，正在调用解析云函数…",
  });
  return {
    fileID: result.fileID,
    fileName: file.name,
    mimeType: file.type,
    downloadUrl,
  };
}

async function requestParse(
  fileID: string,
  fileName: string,
  mimeType: string,
  downloadUrl: string,
  onProgress?: (event: CloudProgress) => void,
) {
  if (!PARSE_URL) {
    throw new Error("还没有配置 NEXT_PUBLIC_CLOUDBASE_PARSE_URL");
  }

  onProgress?.({
    phase: "parsing",
    progress: 40,
    message: "云函数正在提取 PDF 文本并调用 DeepSeek…",
  });

  const response = await fetch(PARSE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileID, fileName, mimeType, downloadUrl }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    status?: string;
    result?: CloudTreeResult;
    taskId?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `解析失败（HTTP ${response.status}）`);
  }
  if (payload.status === "done" && payload.result) {
    onProgress?.({
      phase: "done",
      progress: 100,
      message: "解析完成",
    });
    return payload.result;
  }
  if (!payload.taskId) {
    throw new Error("云函数没有返回 taskId 或解析结果");
  }
  return poll(payload.taskId, onProgress);
}

async function poll(
  taskId: string,
  onProgress?: (event: CloudProgress) => void,
) {
  if (!TASK_URL) {
    throw new Error("还没有配置 NEXT_PUBLIC_CLOUDBASE_TASK_URL");
  }

  const startedAt = Date.now();
  let delay = 1000;

  while (Date.now() - startedAt < MAX_WAIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    onProgress?.({
      phase: "polling",
      progress: 55,
      message: "长文档已进入队列，正在等待 worker…",
    });

    const url = `${TASK_URL}${TASK_URL.includes("?") ? "&" : "?"}taskId=${encodeURIComponent(taskId)}`;
    const response = await fetch(url);
    const payload = (await response.json().catch(() => ({}))) as {
      status?: string;
      result?: CloudTreeResult;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || `任务查询失败（HTTP ${response.status}）`);
    }
    if (payload.status === "done" && payload.result) {
      onProgress?.({
        phase: "done",
        progress: 100,
        message: "长文档解析完成",
      });
      return payload.result;
    }
    if (payload.status === "error") {
      throw new Error(payload.error || "解析任务失败");
    }

    delay = Math.min(3000, Math.round(delay * 1.5));
  }

  throw new Error("解析超时，请稍后重试");
}

export async function parsePdfWithCloudBase(
  file: File,
  onProgress?: (event: CloudProgress) => void,
): Promise<CloudTreeResult> {
  const uploaded = await upload(file, onProgress);
  return requestParse(
    uploaded.fileID,
    uploaded.fileName,
    uploaded.mimeType,
    uploaded.downloadUrl,
    onProgress,
  );
}

function normalizeGrade(raw: unknown): HomeworkGrade {
  const record =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const items: GradeItem[] = (Array.isArray(record.items) ? record.items : [])
    .slice(0, 40)
    .map((item, index) => {
      const row =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : {};
      const text = (value: unknown) =>
        typeof value === "string" ? value.trim() : "";
      return {
        number: text(row.number) || String(index + 1),
        question: text(row.question),
        studentAnswer: text(row.studentAnswer),
        correctAnswer: text(row.correctAnswer),
        correct: row.correct === true,
        comment: text(row.comment),
        knowledgePoint: text(row.knowledgePoint),
      };
    })
    .filter((item) => item.question || item.studentAnswer);

  const correctCount = items.filter((item) => item.correct).length;
  const wrongCount = items.length - correctCount;
  const allCorrect = items.length > 0 && items.every((item) => item.correct);
  const hasFlag =
    typeof record.fully_correct === "boolean" ||
    typeof record.fullyCorrect === "boolean";
  const modelFlag =
    record.fully_correct === true || record.fullyCorrect === true;
  const fullyCorrect =
    items.length > 0 && (hasFlag ? modelFlag && allCorrect : allCorrect);
  const score = fullyCorrect
    ? 100
    : Math.round(
        Math.min(
          100,
          Math.max(
            0,
            Number(record.score) >= 0
              ? Number(record.score)
              : items.length
                ? (correctCount / items.length) * 100
                : 0,
          ),
        ),
      );
  const summary =
    typeof record.summary === "string"
      ? record.summary
      : `共识别 ${items.length} 道题，正确 ${correctCount} 道，错误 ${wrongCount} 道。`;

  return {
    summary: fullyCorrect
      ? summary.includes("完全正确")
        ? summary
        : `回答完全正确。${summary}`
      : summary,
    score,
    correctCount,
    wrongCount,
    fullyCorrect,
    items,
    advice:
      typeof record.advice === "string" ? record.advice.trim() : "",
  };
}

export async function gradeWithCloudBase(
  file: File,
  subject: string,
  onProgress?: (event: CloudProgress) => void,
): Promise<HomeworkGrade> {
  if (!file) throw new Error("请先选择作业图片");
  if (!String(file.type || "").startsWith("image/")) {
    throw new Error("作业批改需要 JPG / PNG / WebP 图片");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("图片不能超过 15MB");
  }
  if (!PARSE_URL) {
    throw new Error("还没有配置 NEXT_PUBLIC_CLOUDBASE_PARSE_URL");
  }

  const app = await getApp();
  onProgress?.({
    phase: "uploading",
    progress: 15,
    message: "正在上传作业图片到 CloudBase…",
  });
  const result = await app.uploadFile({
    cloudPath: `knowseq/homework/${Date.now()}-${file.name.replace(
      /[^\w.\-\u4e00-\u9fa5]/g,
      "_",
    )}`,
    filePath: file,
  });
  if (!result.fileID) throw new Error("云存储没有返回 fileID");
  const downloadUrl = await getDownloadUrl(app, result.fileID);

  onProgress?.({
    phase: "parsing",
    progress: 45,
    message: "qwen3-vl-plus 正在逐题批改…",
  });
  const response = await fetch(PARSE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "grade",
      fileID: result.fileID,
      downloadUrl,
      fileName: file.name,
      mimeType: file.type,
      subject,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    data?: unknown;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `批改失败（HTTP ${response.status}）`);
  }
  onProgress?.({ phase: "done", progress: 100, message: "批改完成" });
  return normalizeGrade(payload.data);
}

async function postAction<T>(body: Record<string, unknown>): Promise<T> {
  if (!PARSE_URL) {
    throw new Error("还没有配置 NEXT_PUBLIC_CLOUDBASE_PARSE_URL");
  }
  const response = await fetch(PARSE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `CloudBase 请求失败（HTTP ${response.status}）`);
  }
  if (!payload.data) throw new Error("CloudBase 没有返回 data");
  return payload.data;
}

export async function questionWithCloudBase(input: {
  node: string;
  path: string[];
  examples: string[];
}): Promise<PracticeQuestion> {
  return postAction<PracticeQuestion>({
    action: "question",
    node: input.node,
    path: input.path,
    examples: input.examples,
  });
}

export async function explainWithCloudBase(input: {
  node: string;
  path: string[];
  question: string;
}): Promise<Explanation> {
  return postAction<Explanation>({
    action: "explain",
    node: input.node,
    path: input.path,
    question: input.question,
  });
}

export async function pingCloudBase(): Promise<{
  ok: boolean;
  latency?: number;
  reply?: string;
  model?: string;
}> {
  return postAction({
    action: "ping",
  });
}

async function uploadImageForAI(file: File) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    throw new Error("需要 JPG / PNG / WebP 图片");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("图片不能超过 15MB");
  }
  const app = await getApp();
  const result = await app.uploadFile({
    cloudPath: `knowseq/vision/${Date.now()}-${file.name.replace(
      /[^\w.\-\u4e00-\u9fa5]/g,
      "_",
    )}`,
    filePath: file,
  });
  if (!result.fileID) throw new Error("云存储没有返回 fileID");
  return {
    fileID: result.fileID,
    downloadUrl: await getDownloadUrl(app, result.fileID),
    fileName: file.name,
    mimeType: file.type || "image/jpeg",
  };
}

export async function solveWithCloudBase(
  file: File,
): Promise<{ question: string; answer: string; knowledgePoint: string; difficulty: string }> {
  const uploaded = await uploadImageForAI(file);
  return postAction({
    action: "solve",
    ...uploaded,
  });
}

export async function diagnoseWithCloudBase(
  file: File,
  question: string,
  standardAnswer: string,
): Promise<import("@/lib/types").Diagnosis> {
  const uploaded = await uploadImageForAI(file);
  return postAction({
    action: "diagnose",
    ...uploaded,
    question,
    standardAnswer,
  });
}

export async function reportWithCloudBase(input: {
  mistakes: Array<{
    question: string;
    standardAnswer: string;
    diagnosis: unknown;
  }>;
  knowledgeCount: number;
}): Promise<import("@/lib/types").StudyReport> {
  return postAction({
    action: "report",
    mistakes: input.mistakes,
    knowledgeCount: input.knowledgeCount,
  });
}

export async function workspaceWithCloudBase(
  files: File[],
  ocrTexts: string[],
  onProgress?: (event: CloudProgress) => void,
): Promise<ParseResult> {
  if (files.length === 0) throw new Error("没有上传资料");
  const app = await getApp();
  const uploaded: Array<Record<string, string>> = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const isPdf =
      file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const isImage =
      String(file.type || "").startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
    if (!isPdf && !isImage) {
      throw new Error(`不支持的资料类型：${file.name}`);
    }
    onProgress?.({
      phase: "uploading",
      progress: 8 + Math.round((index / files.length) * 30),
      message: `正在上传 ${file.name} 到 CloudBase…`,
    });
    const result = await app.uploadFile({
      cloudPath: `knowseq/workspace/${Date.now()}-${index}-${file.name.replace(
        /[^\w.\-\u4e00-\u9fa5]/g,
        "_",
      )}`,
      filePath: file,
    });
    if (!result.fileID) throw new Error("云存储没有返回 fileID");
    uploaded.push({
      fileID: result.fileID,
      downloadUrl: await getDownloadUrl(app, result.fileID),
      fileName: file.name,
      mimeType: file.type || (isPdf ? "application/pdf" : "image/jpeg"),
      ocrText: ocrTexts[index] || "",
    });
  }

  onProgress?.({
    phase: "parsing",
    progress: 45,
    message: "CloudBase 正在提取文本并生成知识树…",
  });
  return postAction<ParseResult>({
    action: "workspace",
    files: uploaded,
  });
}
