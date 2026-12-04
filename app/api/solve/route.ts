import { NextRequest } from "next/server";
import {
  ApiError,
  asString,
  assertVisionModel,
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import {
  chatCompletion,
  parseModelJson,
  toRecord,
} from "@/lib/llm";
import { buildSolvePrompt } from "@/lib/prompts";
import type { SolvedQuestion } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const MAX_IMAGE_DATA_URL = 9 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    assertVisionModel(settings);

    const body = await request.json();
    const image = asString(body.image).trim();

    if (!image || !/^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i.test(image)) {
      throw new ApiError("请先上传一张清晰的题目图片。", 400, "NO_IMAGE");
    }
    if (image.length > MAX_IMAGE_DATA_URL) {
      throw new ApiError("图片体积过大，请压缩到 8MB 以内。", 413, "IMAGE_TOO_LARGE");
    }

    const raw = await chatCompletion({
      settings,
      model: settings.visionModel,
      messages: [
        {
          role: "system",
          content:
            "你是一位严谨的老师，只负责正确解题与识别题目，不评价学生。只输出 JSON。",
        },
        {
          role: "user",
          content: [
            { type: "text", text: buildSolvePrompt() },
            { type: "image_url", image_url: { url: image, detail: "high" } },
          ],
        },
      ],
      temperature: 0.1,
      maxTokens: 4096,
      timeoutMs: 150_000,
    });

    const record = toRecord(parseModelJson(raw, "object"));
    const answer = asString(record.answer).trim();
    if (!answer) {
      throw new ApiError(
        "模型没有生成有效标准答案，请换一张更清晰的图片重试。",
        502,
        "EMPTY_ANSWER",
      );
    }

    const data: SolvedQuestion = {
      question: asString(record.question).trim(),
      answer,
      knowledgePoint: asString(record.knowledgePoint).trim(),
      difficulty: asString(record.difficulty).trim() || "未标注",
    };

    return Response.json({ data, model: settings.visionModel });
  } catch (error) {
    return errorResponse(error);
  }
}
