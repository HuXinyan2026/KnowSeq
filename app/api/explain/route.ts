import { NextRequest } from "next/server";
import {
  ApiError,
  asString,
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import {
  chatCompletion,
  parseModelJson,
  toArray,
  toRecord,
  toStringArray,
} from "@/lib/llm";
import { buildExplainPrompt } from "@/lib/prompts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    const body = await request.json();
    const node = asString(body.node).trim().slice(0, 80);
    const path = Array.isArray(body.path)
      ? body.path
          .filter((item: unknown): item is string => typeof item === "string")
          .slice(0, 10)
      : [];
    const question = asString(body.question).trim().slice(0, 500);

    if (!node) {
      throw new ApiError("请先选择一个知识点。", 400, "NO_NODE");
    }

    const raw = await chatCompletion({
      settings,
      messages: [
        {
          role: "system",
          content:
            "你是一位善于把复杂概念讲清楚的老师。严格输出 JSON，不要使用 Markdown 代码围栏。",
        },
        {
          role: "user",
          content: buildExplainPrompt(node, path, question),
        },
      ],
      temperature: 0.35,
      maxTokens: 3200,
      timeoutMs: 100_000,
    });

    const parsed = toRecord(parseModelJson(raw, "object"));
    const answer = asString(parsed.answer).trim();
    if (!answer) {
      throw new ApiError(
        "模型没有给出有效讲解，请重试。",
        502,
        "EMPTY_EXPLANATION",
      );
    }

    const similarQuestions = toArray(parsed.similarQuestions)
      .slice(0, 3)
      .map((item) => {
        const record = toRecord(item);
        return {
          question: asString(record.question).trim(),
          hint: asString(record.hint).trim(),
          answer: asString(record.answer).trim(),
        };
      })
      .filter((item) => item.question);

    return Response.json({
      data: {
        answer,
        keyPoints: toStringArray(parsed.keyPoints, 6),
        example: asString(parsed.example).trim(),
        similarQuestions,
      },
      model: settings.textModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
