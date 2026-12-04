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
  toStringArray,
} from "@/lib/llm";
import { buildDiagnosePrompt } from "@/lib/prompts";
import type {
  Diagnosis,
  DiagnosisAnnotation,
  DiagnosisStep,
  StepStatus,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const MAX_IMAGE_DATA_URL = 9 * 1024 * 1024;

function normalizeStatus(value: unknown): StepStatus {
  return value === "correct" || value === "wrong" || value === "stuck"
    ? value
    : "stuck";
}

function normalizeDiagnosis(raw: unknown): Diagnosis {
  const record = toRecord(raw);
  const summary = asString(record.summary).trim();
  if (!summary) {
    throw new ApiError(
      "模型没有返回有效的错题诊断，请换一张更清晰的图片重试。",
      502,
      "EMPTY_DIAGNOSIS",
    );
  }

  const steps: DiagnosisStep[] = toArray(record.steps)
    .slice(0, 14)
    .map((item) => {
      const step = toRecord(item);
      return {
        step: asString(step.step).trim(),
        status: normalizeStatus(step.status),
        comment: asString(step.comment).trim(),
      };
    })
    .filter((item) => item.step);

  const annotations: DiagnosisAnnotation[] = toArray(record.annotations)
    .slice(0, 6)
    .map((item) => {
      const annotation = toRecord(item);
      const severity =
        annotation.severity === "high" || annotation.severity === "low"
          ? annotation.severity
          : "medium";
      const rawX = toNumber(annotation.x, 50);
      const rawY = toNumber(annotation.y, 50);
      return {
        x: clamp(rawX > 0 && rawX <= 1 ? rawX * 100 : rawX, 2, 98),
        y: clamp(rawY > 0 && rawY <= 1 ? rawY * 100 : rawY, 2, 98),
        label: asString(annotation.label).trim().slice(0, 120),
        severity: severity as DiagnosisAnnotation["severity"],
      };
    })
    .filter((item) => item.label);

  return {
    summary,
    errorType: asString(record.errorType).trim() || "待进一步判断",
    whereStuck: asString(record.whereStuck).trim(),
    steps,
    annotations,
    correctSolution: toStringArray(record.correctSolution, 12),
    advice: asString(record.advice).trim(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const settings = getSettingsFromHeaders(request.headers);
    assertVisionModel(settings);

    const body = await request.json();
    const image = asString(body.image).trim();
    const standardAnswer = asString(body.standardAnswer).trim().slice(0, 8000);
    const question = asString(body.question).trim().slice(0, 4000);

    if (!image || !/^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i.test(image)) {
      throw new ApiError(
        "请先上传一张清晰的错题图片。",
        400,
        "NO_MISTAKE_IMAGE",
      );
    }
    if (image.length > MAX_IMAGE_DATA_URL) {
      throw new ApiError(
        "图片体积过大，请压缩到 8MB 以内后重试。",
        413,
        "IMAGE_TOO_LARGE",
      );
    }
    if (!standardAnswer) {
      throw new ApiError(
        "请填写标准答案，AI 需要以此为参考定位错误步骤。",
        400,
        "NO_STANDARD_ANSWER",
      );
    }

    const raw = await chatCompletion({
      settings,
      model: settings.visionModel,
      messages: [
        {
          role: "system",
          content:
            "你是一位严谨的阅卷老师，擅长从学生的手写步骤中定位第一处错误。只输出 JSON。",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: buildDiagnosePrompt(standardAnswer, question),
            },
            {
              type: "image_url",
              image_url: { url: image, detail: "high" },
            },
          ],
        },
      ],
      temperature: 0.15,
      maxTokens: 4096,
      timeoutMs: 150_000,
    });

    const diagnosis = normalizeDiagnosis(parseModelJson(raw, "object"));

    return Response.json({
      data: diagnosis,
      model: settings.visionModel,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
