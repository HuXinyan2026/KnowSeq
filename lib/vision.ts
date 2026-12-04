import { ApiError, assertVisionModel } from "@/lib/server-utils";
import { chatCompletion, type ChatContent } from "@/lib/llm";
import { buildOcrPrompt } from "@/lib/prompts";
import type { ApiSettings } from "@/lib/types";

export async function ocrImagesWithVision(
  settings: ApiSettings,
  images: { dataUrl: string; name: string }[],
): Promise<string> {
  assertVisionModel(settings);
  if (images.length === 0) return "";

  const results: string[] = [];
  const batchSize = 2;

  for (let start = 0; start < images.length; start += batchSize) {
    const batch = images.slice(start, start + batchSize);
    if (!batch.every((image) => /^data:image\//.test(image.dataUrl))) {
      throw new ApiError("图片数据格式不正确。", 400, "BAD_IMAGE");
    }

    const content: ChatContent = [
      {
        type: "text",
        text: buildOcrPrompt(
          batch.map((image) => image.name).join("、"),
          batch.length > 1 ? "多页连续内容" : undefined,
        ),
      },
      ...batch.map((image) => ({
        type: "image_url" as const,
        image_url: { url: image.dataUrl, detail: "high" as const },
      })),
    ];

    const text = await chatCompletion({
      settings,
      model: settings.visionModel,
      messages: [
        {
          role: "system",
          content: "你只做逐字 OCR，不解释、不总结、不编造。",
        },
        { role: "user", content },
      ],
      temperature: 0,
      maxTokens: 4096,
      timeoutMs: 120_000,
    });

    if (text.trim()) results.push(text.trim());
  }

  return results.join("\n\n");
}

export function bufferToDataUrl(buffer: Buffer, mime: string): string {
  return `data:${mime || "image/jpeg"};base64,${buffer.toString("base64")}`;
}
