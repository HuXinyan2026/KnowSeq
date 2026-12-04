"use client";

import type { Worker } from "tesseract.js";

const STATUS_LABELS: Record<string, string> = {
  "loading tesseract core": "加载 OCR 引擎",
  "initializing tesseract": "初始化识别器",
  "loading language traineddata": "下载中文识别模型",
  "initializing api": "准备识别环境",
  "recognizing text": "识别图片文字",
};

export interface OcrProgress {
  fileIndex: number;
  total: number;
  overall: number;
  status: string;
}

export interface OcrImageResult {
  text: string;
  confidence: number;
}

export async function recognizeImages(
  files: File[],
  onProgress: (progress: OcrProgress) => void,
): Promise<{ results: OcrImageResult[]; error?: string }> {
  if (files.length === 0) return { results: [] };

  let worker: Worker | null = null;
  const results: OcrImageResult[] = [];

  try {
    onProgress({
      fileIndex: 0,
      total: files.length,
      overall: 0,
      status: "加载 OCR 引擎",
    });

    const { createWorker } = await import("tesseract.js");
    let currentFile = 0;

    worker = await createWorker("chi_sim+eng", 1, {
      logger: (message: { status: string; progress: number }) => {
        const label = STATUS_LABELS[message.status] || "识别中";
        const fileProgress =
          typeof message.progress === "number" ? message.progress : 0;
        const overall = Math.min(
          0.99,
          (currentFile + Math.min(1, Math.max(0, fileProgress))) / files.length,
        );
        onProgress({
          fileIndex: currentFile,
          total: files.length,
          overall,
          status:
            message.status === "loading language traineddata"
              ? "首次识别需下载中文模型，请稍候"
              : label,
        });
      },
    });

    for (let index = 0; index < files.length; index += 1) {
      currentFile = index;
      onProgress({
        fileIndex: index,
        total: files.length,
        overall: index / files.length,
        status: `正在识别第 ${index + 1}/${files.length} 张图片`,
      });
      const result = await worker.recognize(files[index]);
      results.push({
        text: result.data.text?.trim() ?? "",
        confidence:
          typeof result.data.confidence === "number"
            ? result.data.confidence
            : 0,
      });
    }

    onProgress({
      fileIndex: files.length - 1,
      total: files.length,
      overall: 1,
      status: "图片文字识别完成",
    });

    return { results };
  } catch (error) {
    return {
      results,
      error:
        error instanceof Error
          ? `浏览器 OCR 失败：${error.message}`
          : "浏览器 OCR 失败",
    };
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore worker shutdown errors.
      }
    }
  }
}
