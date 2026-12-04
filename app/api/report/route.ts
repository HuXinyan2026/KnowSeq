import { NextRequest } from "next/server";
import {
  ApiError,
  asString,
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
  toStringArray,
} from "@/lib/llm";
import { buildReportPrompt } from "@/lib/prompts";
import type {
  Diagnosis,
  MistakeRecord,
  ReportDimension,
  StudyReport,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const DIMENSION_DEFS: { key: string; name: string }[] = [
  { key: "calculation", name: "计算严谨" },
  { key: "concept", name: "概念理解" },
  { key: "reading", name: "审题提取" },
  { key: "procedure", name: "步骤规范" },
  { key: "transfer", name: "迁移应用" },
];

function digestMistakes(input: unknown): {
  digest: string;
  count: number;
  knowledgeCount: number;
} {
  const list = Array.isArray(input) ? input.slice(0, 30) : [];
  const lines: string[] = [];

  list.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const record = item as Partial<MistakeRecord>;
    const diagnosis = (record.diagnosis || {}) as Partial<Diagnosis>;
    if (!diagnosis.summary && !diagnosis.errorType) return;

    const steps = Array.isArray(diagnosis.steps)
      ? diagnosis.steps
          .slice(0, 6)
          .map((step) => `${step.step}（${step.comment}）`)
          .join("；")
      : "";

    lines.push(
      `【错题 ${index + 1}】
题目：${asString(record.question).slice(0, 500) || "以图片为准"}
标准答案：${asString(record.standardAnswer).slice(0, 500)}
错误类型：${asString(diagnosis.errorType)}
诊断：${asString(diagnosis.summary)}
卡点：${asString(diagnosis.whereStuck)}
关键步骤：${steps.slice(0, 1000)}`,
    );
  });

  return {
    digest: lines.join("\n\n").slice(0, 22_000),
    count: lines.length,
    knowledgeCount: 0,
  };
}

function normalizeReport(raw: unknown): StudyReport {
  const record = toRecord(raw);
  const summary = asString(record.summary).trim();
  if (!summary) {
    throw new ApiError(
      "模型没有生成有效报告，请重试。",
      502,
      "EMPTY_REPORT",
    );
  }

  const dimensionsRaw = toArray(record.dimensions);
  const dimensions: ReportDimension[] = [];

  for (const definition of DIMENSION_DEFS) {
    const found = dimensionsRaw.find((item) => {
      const dimension = toRecord(item);
      return (
        asString(dimension.key).toLowerCase() === definition.key ||
        asString(dimension.name).includes(definition.name.slice(0, 2))
      );
    });

    if (!found) continue;
    const dimension = toRecord(found);
    dimensions.push({
      key: definition.key,
      name: definition.name,
      score: Math.round(clamp(toNumber(dimension.score, 0), 0, 100)),
      comment: asString(dimension.comment).trim(),
    });
  }

  if (dimensions.length < 5) {
    throw new ApiError(
      "模型返回的能力维度不完整，请重新生成一次。",
      502,
      "INCOMPLETE_REPORT",
    );
  }

  const plan = toArray(record.plan)
    .slice(0, 5)
    .map((item) => {
      const planItem = toRecord(item);
      return {
        title: asString(planItem.title).trim(),
        detail: asString(planItem.detail).trim(),
      };
    })
    .filter((item) => item.title && item.detail);

  return {
    summary,
    longReport:
      asString(record.longReport).trim() ||
      asString(record.long_report).trim() ||
      summary,
    dimensions,
    patterns: toStringArray(record.patterns, 6),
    suggestions: toStringArray(record.suggestions, 8),
    plan,
    encouragement: asString(record.encouragement).trim(),
    createdAt: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    const body = await request.json();
    const mistakes = Array.isArray(body.mistakes) ? body.mistakes : [];

    if (mistakes.length === 0) {
      throw new ApiError(
        "错题本还是空的，请先录入并分析至少一道错题。",
        400,
        "NO_MISTAKES",
      );
    }

    const { digest, count } = digestMistakes(mistakes);
    const knowledgeCount = Math.max(
      0,
      Math.min(1000, toNumber(body.knowledgeCount, 0)),
    );

    if (count === 0) {
      throw new ApiError(
        "没有可用于分析的错题诊断，请先完成错题分析。",
        400,
        "NO_DIAGNOSIS",
      );
    }

    const raw = await chatCompletion({
      settings,
      messages: [
        {
          role: "system",
          content:
            "你是一位基于证据说话的学习教练。不要编造学生数据，只分析给定记录。严格输出 JSON。",
        },
        {
          role: "user",
          content: buildReportPrompt(digest, count, knowledgeCount),
        },
      ],
      temperature: 0.35,
      maxTokens: 4000,
      timeoutMs: 150_000,
    });

    const report = normalizeReport(parseModelJson(raw, "object"));

    return Response.json({
      data: report,
      model: settings.textModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
