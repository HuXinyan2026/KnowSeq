import {
  fetch as undiciFetch,
  ProxyAgent,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
} from "undici";
import { ApiError, assertTextModel } from "@/lib/server-utils";
import type { ApiSettings } from "@/lib/types";

export type ChatTextPart = { type: "text"; text: string };
export type ChatImagePart = {
  type: "image_url";
  image_url: { url: string; detail?: "auto" | "low" | "high" };
};
export type ChatContent = string | Array<ChatTextPart | ChatImagePart>;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: ChatContent;
}

interface ChatOptions {
  settings: ApiSettings;
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

function resolveChatUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  return `${normalized}/chat/completions`;
}

export const MATH_FORMAT_RULE =
  "所有数学公式必须使用 $...$（行内）或 $$...$$（独立公式）包裹。禁止使用 \\(...\\)、\\[...\\] 等其它分隔符；公式内部保持合法 LaTeX。";

let cachedProxyUrl = "";
let cachedDispatcher: Dispatcher | null = null;

function resolveProxyUrl(settings: ApiSettings): string {
  return (
    settings.proxyUrl ||
    process.env.PROXY_URL ||
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    ""
  ).trim();
}

function getDispatcher(settings: ApiSettings): {
  dispatcher?: Dispatcher;
  proxyUrl: string;
} {
  const proxyUrl = resolveProxyUrl(settings);
  if (!proxyUrl) return { proxyUrl: "" };

  if (!/^https?:\/\//i.test(proxyUrl)) {
    throw new ApiError(
      "代理地址格式不正确，请填写 http://代理主机:端口 这类 HTTP 代理；没有代理请留空。",
      400,
      "BAD_PROXY_URL",
    );
  }

  if (!cachedDispatcher || cachedProxyUrl !== proxyUrl) {
    cachedProxyUrl = proxyUrl;
    cachedDispatcher = new ProxyAgent(proxyUrl);
  }

  return { dispatcher: cachedDispatcher, proxyUrl };
}

function appendMathRule(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    if (message.role !== "system" || typeof message.content !== "string") {
      return message;
    }
    if (message.content.includes("所有数学公式必须使用")) return message;
    return {
      ...message,
      content: `${message.content}\n\n输出格式硬性要求：${MATH_FORMAT_RULE}`,
    };
  });
}

function safeJson(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const record = part as Record<string, unknown>;
          if (typeof record.text === "string") return record.text;
        }
        return "";
      })
      .join("")
      .trim();
  }
  return "";
}

export async function chatCompletion({
  settings,
  model,
  messages,
  temperature = 0.2,
  maxTokens = 4096,
  timeoutMs = 110_000,
}: ChatOptions): Promise<string> {
  assertTextModel(settings);

  const chosenModel = model || settings.textModel;
  if (!chosenModel) {
    throw new ApiError("没有选择模型。", 400, "NO_MODEL");
  }

  const { dispatcher, proxyUrl } = getDispatcher(settings);

  let response: Response;
  try {
    const requestInit: UndiciRequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        messages: appendMathRule(messages),
        temperature,
        max_tokens: maxTokens,
        stream: false,
        // Qwen3 系列默认可能开启思考模式，解析/出题这类结构化任务
        // 不需要思考，关闭后可显著降低延迟，避免单段 50s 超时。
        ...(/^qwen3/i.test(chosenModel) ? { enable_thinking: false } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (dispatcher) requestInit.dispatcher = dispatcher;

    response = (await undiciFetch(
      resolveChatUrl(settings.baseUrl),
      requestInit,
    )) as unknown as Response;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new ApiError(
        "模型响应超时。资料较长或接口较慢，请稍后重试。",
        504,
        "MODEL_TIMEOUT",
      );
    }
    throw new ApiError(
      `无法连接模型接口：${
        error instanceof Error ? error.message : "网络错误"
      }。${
        proxyUrl
          ? `当前使用代理 ${proxyUrl}，请确认代理已开启并允许访问该 API。`
          : "当前未使用代理；如需代理，请在设置中填写，或配置 HTTPS_PROXY。"
      }`,
      502,
      "MODEL_NETWORK",
    );
  }

  const raw = await response.text();
  const json = safeJson(raw);

  if (!response.ok) {
    const errorObject = json?.error;
    const message =
      errorObject && typeof errorObject === "object"
        ? String((errorObject as Record<string, unknown>).message || "")
        : typeof errorObject === "string"
          ? errorObject
          : raw.slice(0, 300);

    if (response.status === 401 || response.status === 403) {
      throw new ApiError(
        "API Key 无效或没有该模型的权限。请到设置中检查。",
        401,
        "BAD_API_KEY",
      );
    }
    if (response.status === 429) {
      throw new ApiError(
        "模型接口请求过于频繁或额度不足，请稍后再试。",
        429,
        "RATE_LIMIT",
      );
    }
    throw new ApiError(
      `模型接口返回 ${response.status}：${message || "未知错误"}`,
      502,
      "MODEL_ERROR",
    );
  }

  if (!json) {
    throw new ApiError(
      "模型接口返回了无法识别的数据格式。",
      502,
      "BAD_MODEL_RESPONSE",
    );
  }

  const choices = json.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new ApiError(
      "模型没有返回内容，请检查模型名称或接口是否兼容 OpenAI 格式。",
      502,
      "EMPTY_MODEL_RESPONSE",
    );
  }

  const first = choices[0] as Record<string, unknown>;
  const message = first?.message as Record<string, unknown> | undefined;
  const content = extractContent(message?.content);

  if (!content) {
    throw new ApiError(
      "模型返回了空内容，请重试或更换模型。",
      502,
      "EMPTY_MODEL_CONTENT",
    );
  }

  return content;
}

export function parseModelJson(
  raw: string,
  expected: "array" | "object",
): unknown {
  let text = raw
    .trim()
    .replace(/^```(?:json|JSON)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const open = expected === "array" ? "[" : "{";
  const close = expected === "array" ? "]" : "}";
  const start = text.indexOf(open);
  const end = text.lastIndexOf(close);

  if (start >= 0 && end > start) {
    text = text.slice(start, end + 1);
  }

  const attempts = [
    text,
    text.replace(/,\s*([}\]])/g, "$1"),
    text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'"),
  ];

  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt) as unknown;
    } catch {
      // Try the next cleanup strategy.
    }
  }

  throw new ApiError(
    "模型返回的内容不是有效 JSON。请重试；如果反复出现，请更换更擅长结构化输出的模型。",
    502,
    "MODEL_JSON_ERROR",
  );
}

export function toStringArray(value: unknown, limit = 8): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, limit);
}

export function toNumber(value: unknown, fallback = 0): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
