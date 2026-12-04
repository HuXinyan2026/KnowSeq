import { NextRequest } from "next/server";
import {
  ApiError,
  asString,
  assertTextModel,
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import {
  chatCompletion,
  parseModelJson,
  toRecord,
} from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    assertTextModel(settings);

    const body = await request.json();
    const question = asString(body.question).trim();
    const knowledgePoint = asString(body.knowledgePoint).trim();

    if (!question) {
      throw new ApiError("缺少题目内容。", 400, "NO_QUESTION");
    }

    const raw = await chatCompletion({
      settings,
      model: settings.textModel,
      messages: [
        {
          role: "system",
          content:
            "你是一位严谨的老师，负责给出题目的标准答案和简明解析。只输出 JSON，不要输出其他内容。",
        },
        {
          role: "user",
          content: [
            `题目：${question}`,
            `知识点：${knowledgePoint || "未标注"}`,
            "",
            '请输出 JSON：{"answer":"标准答案","explanation":"解题思路与关键步骤"}',
          ].join("\n"),
        },
      ],
      temperature: 0.1,
      maxTokens: 2500,
      timeoutMs: 50_000,
    });

    const record = toRecord(parseModelJson(raw, "object"));
    const answer = asString(record.answer).trim();
    if (!answer) {
      throw new ApiError("模型没有生成有效答案，请重试。", 502, "EMPTY_ANSWER");
    }

    return Response.json({
      data: {
        answer,
        explanation: asString(record.explanation).trim(),
      },
      model: settings.textModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
