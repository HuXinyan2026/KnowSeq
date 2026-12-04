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
  toRecord,
  toStringArray,
} from "@/lib/llm";
import { buildQuestionPrompt } from "@/lib/prompts";
import type { PracticeQuestion } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    const body = await request.json();
    const node = asString(body.node).trim().slice(0, 100);
    const path = toStringArray(body.path, 10);
    const examples = toStringArray(body.examples, 5);

    if (!node) {
      throw new ApiError("请先选择一个知识点。", 400, "NO_NODE");
    }

    const raw = await chatCompletion({
      settings,
      messages: [
        {
          role: "system",
          content:
            "你是一位擅长因材施教的命题老师。严格输出 JSON，不要 Markdown 代码围栏。",
        },
        {
          role: "user",
          content: buildQuestionPrompt(node, path, examples),
        },
      ],
      temperature: 0.6,
      maxTokens: 2200,
      timeoutMs: 100_000,
    });

    const record = toRecord(parseModelJson(raw, "object"));
    const question = asString(record.question).trim();
    const answer = asString(record.answer).trim();
    if (!question || !answer) {
      throw new ApiError("AI 没有生成完整题目，请重试。", 502, "EMPTY_QUESTION");
    }

    const data: PracticeQuestion = {
      question,
      answer,
      hint: asString(record.hint).trim(),
      knowledgePoint: node,
    };

    return Response.json({ data, model: settings.textModel });
  } catch (error) {
    return errorResponse(error);
  }
}
