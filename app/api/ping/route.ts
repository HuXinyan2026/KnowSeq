import { NextRequest } from "next/server";
import {
  errorResponse,
  getSettingsFromHeaders,
} from "@/lib/server-utils";
import { chatCompletion } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    let model = "";
    try {
      const body = await request.json();
      model = typeof body.model === "string" ? body.model : "";
    } catch {
      model = "";
    }

    const startedAt = Date.now();
    const reply = await chatCompletion({
      settings,
      model: model || settings.textModel,
      messages: [
        {
          role: "user",
          content: "这是一次连通性测试。请只回复两个字符：OK",
        },
      ],
      temperature: 0,
      maxTokens: 8,
      timeoutMs: 35_000,
    });

    return Response.json({
      ok: true,
      latency: Date.now() - startedAt,
      reply: reply.slice(0, 40),
      model: model || settings.textModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
