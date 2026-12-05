/**
 * KnowSeq CloudBase browser client.
 *
 * Install in the frontend:
 *   npm install @cloudbase/js-sdk
 *
 * Configure once before using:
 *   window.__KNOWSEQ_CLOUD__ = {
 *     envId: "late-gecko-d7g95fuete4927ecb",
 *     parseUrl: "https://<your-http-service>/parse",
 *     taskUrl: "https://<your-http-service>/task",
 *   };
 *
 * This module deliberately contains no click-to-page-flip handler.
 */
import cloudbase from "@cloudbase/js-sdk";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_POLL_MS = 10 * 60 * 1000;

let appPromise = null;

function config() {
  const value = globalThis.__KNOWSEQ_CLOUD__ || {};
  return {
    envId: value.envId || "late-gecko-d7g95fuete4927ecb",
    parseUrl: value.parseUrl || "",
    taskUrl: value.taskUrl || "",
  };
}

export async function getCloudBaseApp() {
  if (appPromise) return appPromise;

  appPromise = (async () => {
    const { envId } = config();
    const app = cloudbase.init({ env: envId });
    const auth = app.auth({ persistence: "local" });
    const loginState = await auth.getLoginState();
    if (!loginState) {
      await auth.anonymousAuthProvider().signIn();
    }
    return app;
  })();

  return appPromise;
}

export function validateFile(file) {
  if (!file) throw new Error("请选择文件");
  const isPdf =
    file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  const isImage =
    String(file.type || "").startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name || "");

  if (!isPdf && !isImage) {
    throw new Error("只支持 PDF、JPG、PNG、WebP");
  }
  if (isPdf && file.size > MAX_PDF_BYTES) {
    throw new Error("PDF 不能超过 25MB");
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) {
    throw new Error("图片不能超过 15MB");
  }
  return { isPdf, isImage };
}

export async function uploadToCloud(file, onProgress) {
  validateFile(file);
  const app = await getCloudBaseApp();
  const safeName = String(file.name || "upload")
    .replace(/[^\w.\-\u4e00-\u9fa5]/g, "_")
    .slice(0, 120);
  const cloudPath = `knowseq/uploads/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}-${safeName}`;

  onProgress?.({ phase: "uploading", progress: 5, message: "正在上传到云存储…" });
  const result = await app.uploadFile({
    cloudPath,
    filePath: file,
  });

  if (!result?.fileID) {
    throw new Error("云存储没有返回 fileID");
  }
  onProgress?.({ phase: "uploading", progress: 35, message: "文件已上传" });
  return { fileID: result.fileID, cloudPath, fileName: file.name, mimeType: file.type };
}

export async function requestParse({ fileID, fileName, mimeType }, onProgress) {
  const { parseUrl } = config();
  if (!parseUrl) {
    throw new Error("还没有配置 parseUrl（CloudBase HTTP 云函数地址）");
  }

  onProgress?.({ phase: "parsing", progress: 42, message: "云函数正在解析文件…" });
  const response = await fetch(parseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileID, fileName, mimeType }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `解析失败（HTTP ${response.status}）`);
  }
  if (data.status === "done" && data.result) {
    onProgress?.({ phase: "done", progress: 100, message: "解析完成" });
    return data.result;
  }
  if (!data.taskId) {
    throw new Error("云函数没有返回 taskId 或解析结果");
  }
  return pollTask(data.taskId, onProgress);
}

export async function pollTask(taskId, onProgress) {
  const { taskUrl } = config();
  if (!taskUrl) {
    throw new Error("还没有配置 taskUrl（CloudBase 任务状态地址）");
  }

  const startedAt = Date.now();
  let delay = 1000;

  while (Date.now() - startedAt < MAX_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    onProgress?.({
      phase: "polling",
      progress: 55,
      message: "正在等待长文档解析…",
    });

    const separator = taskUrl.includes("?") ? "&" : "?";
    const response = await fetch(
      `${taskUrl}${separator}taskId=${encodeURIComponent(taskId)}`,
    );
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `任务查询失败（HTTP ${response.status}）`);
    }
    if (data.status === "done" && data.result) {
      onProgress?.({ phase: "done", progress: 100, message: "解析完成" });
      return data.result;
    }
    if (data.status === "error") {
      throw new Error(data.error || "解析任务失败");
    }

    // 1s → 1.5s → 2.25s → 3s（上限），避免高频轮询。
    delay = Math.min(3000, Math.round(delay * 1.5));
  }

  throw new Error("解析超时，请稍后在任务记录中重试");
}

export async function uploadAndParse(file, onProgress) {
  const uploaded = await uploadToCloud(file, onProgress);
  return requestParse(uploaded, onProgress);
}
