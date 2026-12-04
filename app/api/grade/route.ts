import { NextRequest } from "next/server";
import {
  ApiError,
  asString,
  assertVisionModel,
  clamp,
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import {
  chatCompletion,
  parseModelJson,
  toArray,
  toNumber,
  toRecord,
} from "@/lib/llm";
import { buildGradePrompt } from "@/lib/prompts";
import type { GradeItem, HomeworkGrade } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const MAX_IMAGE_DATA_URL = 9 * 1024 * 1024;

function normalizeGrade(raw: unknown): HomeworkGrade {
  const record = toRecord(raw);
  const summary = asString(record.summary).trim();
  const items: GradeItem[] = toArray(record.items)
    .slice(0, 40)
    .map((item, index) => {
      const row = toRecord(item);
      const correct = row.correct === true;
      return {
        number: asString(row.number).trim() || String(index + 1),
        question: asString(row.question).trim(),
        studentAnswer: asString(row.studentAnswer).trim(),
        correctAnswer: asString(row.correctAnswer).trim(),
        correct,
        comment: asString(row.comment).trim(),
        knowledgePoint: asString(row.knowledgePoint).trim(),
      };
    })
    .filter((item) => item.question || item.studentAnswer);

  if (!summary && items.length === 0) {
    throw new ApiError(
      "AI 没有识别出作业内容，请换一张更清晰、正对镜头的照片。",
      502,
      "EMPTY_GRADE",
    );
  }

  const correctCount = items.filter((item) => item.correct).length;
  const wrongCount = items.length - correctCount;
  const hasModelFlag =
    typeof record.fully_correct === "boolean" ||
    typeof record.fullyCorrect === "boolean";
  const modelFullyCorrect =
    record.fully_correct === true || record.fullyCorrect === true;
  const allItemsCorrect =
    items.length > 0 && items.every((item) => item.correct);
  const fullyCorrect =
    items.length > 0 &&
    (hasModelFlag ? modelFullyCorrect && allItemsCorrect : allItemsCorrect);
  const modelScore = toNumber(record.score, -1);
  const score = fullyCorrect
    ? 100
    : modelScore >= 0
      ? Math.round(clamp(modelScore, 0, 100))
      : items.length > 0
        ? Math.round((correctCount / items.length) * 100)
        : 0;

  const finalSummary =
    summary ||
    (fullyCorrect
      ? "回答完全正确，所有题目的最终结果和关键步骤均正确。"
      : `共识别 ${items.length} 道题，正确 ${correctCount} 道，错误 ${wrongCount} 道。`);

  return {
    summary: fullyCorrect
      ? finalSummary.includes("完全正确")
        ? finalSummary
        : `回答完全正确。${finalSummary}`
      : finalSummary,
    score,
    correctCount,
    wrongCount,
    fullyCorrect,
    items,
    advice: asString(record.advice).trim(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    assertVisionModel(settings);

    const body = await request.json();
    const image = asString(body.image).trim();
    const subject = asString(body.subject).trim().slice(0, 60);

    if (!image || !/^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i.test(image)) {
      throw new ApiError("请先上传一张作业照片。", 400, "NO_IMAGE");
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
            "你是一位严谨的阅卷老师，逐题识别、逐题判断。只输出 JSON。",
        },
        {
          role: "user",
          content: [
            { type: "text", text: buildGradePrompt(subject) },
            { type: "image_url", image_url: { url: image, detail: "high" } },
          ],
        },
      ],
      temperature: 0.1,
      maxTokens: 5000,
      timeoutMs: 150_000,
    });

    return Response.json({
      data: normalizeGrade(parseModelJson(raw, "object")),
      model: settings.visionModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
