const tcb = require("@cloudbase/node-sdk");
const http = require("node:http");
const pdf = require("pdf-parse");

let jsonrepair = null;
try {
  ({ jsonrepair } = require("jsonrepair"));
} catch {
  // Optional fallback; the loose parser below still works without it.
}

const ENV_ID = process.env.TCB_ENV || "late-gecko-d7g95fuete4927ecb";
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
const DEEPSEEK_URL =
  process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const VISION_API_KEY =
  process.env.VISION_API_KEY || process.env.DASHSCOPE_API_KEY || "";
const VISION_BASE_URL =
  process.env.VISION_BASE_URL ||
  "https://dashscope.aliyuncs.com/compatible-mode/v1";
const VISION_MODEL = process.env.VISION_MODEL || "qwen3-vl-plus";

const TASKS = "knowseq_parse_tasks";
const FUNCTION_VERSION = "2026-12-05-downloadurl-v2";
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TEXT = 16000;
const SYNC_TEXT_LIMIT = 6000;

const app = tcb.init({ env: ENV_ID });
const db = app.database();

const CORS_HEADERS = {
  // CloudBase HTTP 网关会按请求 Origin 注入 Allow-Origin。
  // 这里不能再写 "*"，否则会变成 "http://localhost:3001,*"，浏览器会拒绝。
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

class ApiError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function reply(statusCode, data) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(data),
  };
}

function bodyOf(event) {
  if (!event || event.body == null) return {};
  let raw = event.body;
  if (event.isBase64Encoded) {
    raw = Buffer.from(raw, "base64").toString("utf8");
  }
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError("请求体不是合法 JSON", 400, "BAD_JSON");
  }
}

function queryOf(event) {
  if (event.queryStringParameters) return event.queryStringParameters;
  if (typeof event.queryString === "string") {
    return Object.fromEntries(new URLSearchParams(event.queryString));
  }
  return event.queryString || {};
}

function isTimer(event) {
  return (
    event &&
    (event.Type === "Timer" ||
      event.type === "Timer" ||
      event.TriggerName ||
      event.triggerName)
  );
}

function isImage(fileName, mimeType) {
  return (
    String(mimeType || "").startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(fileName || ""))
  );
}

function isPdf(fileName, mimeType) {
  return (
    mimeType === "application/pdf" ||
    /\.pdf$/i.test(String(fileName || ""))
  );
}

function normalizeText(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function downloadFile(fileID, downloadUrl) {
  let lastError = "";
  if (downloadUrl && /^https?:\/\//i.test(downloadUrl)) {
    try {
      const response = await fetch(downloadUrl);
      if (response.ok) {
        return Buffer.from(await response.arrayBuffer());
      }
      lastError = `signed URL HTTP ${response.status}`;
      console.warn("[knowseq-api] signed downloadUrl failed:", response.status);
    } catch (error) {
      lastError = `signed URL fetch: ${String(error.message || error).slice(0, 160)}`;
      console.warn(
        "[knowseq-api] signed downloadUrl fetch failed:",
        String(error.message || error).slice(0, 200),
      );
    }
  }

  let result = null;
  try {
    result = await app.downloadFile({ fileID });
  } catch (error) {
    lastError = `${lastError}; SDK download: ${String(error.message || error).slice(0, 160)}`;
    // 某些 Node SDK / Node 24 组合会在 downloadFile 内部读取数组时抛错，
    // 继续走临时 URL 下载，避免整个解析直接失败。
    console.warn(
      "[knowseq-api] downloadFile failed, fallback to temp URL:",
      String(error.message || error).slice(0, 200),
    );
  }
  if (result && result.fileContent) {
    return Buffer.from(result.fileContent);
  }

  // Fallback for SDK versions that return a temp URL instead of a buffer.
  let temp = null;
  try {
    temp = await app.getTempFileURL({ fileList: [fileID] });
  } catch (error) {
    lastError = `${lastError}; temp URL: ${String(error.message || error).slice(0, 160)}`;
  }
  const url =
    temp?.fileList?.[0]?.tempFileURL || temp?.fileList?.[0]?.download_url;
  if (!url) {
    throw new ApiError(
      `无法从云存储下载文件${lastError ? `（${lastError}）` : ""}`,
      502,
      "DOWNLOAD_FAILED",
    );
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new ApiError(
      `云存储临时链接下载失败（HTTP ${response.status}）`,
      502,
      "DOWNLOAD_FAILED",
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

async function extractText({ buffer, fileName, mimeType }) {
  if (isImage(fileName, mimeType)) {
    // 占位：接入腾讯云 OCR、Tesseract 或独立视觉模型后在这里返回文字。
    // 不要把 DeepSeek 文本模型当成图片 OCR 使用。
    throw new ApiError(
      "图片 OCR 尚未接入。当前只支持带文字层的 PDF；扫描版 PDF 也请先 OCR。",
      501,
      "OCR_NOT_CONFIGURED",
    );
  }

  if (!isPdf(fileName, mimeType)) {
    throw new ApiError("目前只支持 PDF 和图片", 415, "UNSUPPORTED_FILE");
  }

  let parsed;
  try {
    parsed = await pdf(buffer);
  } catch (error) {
    throw new ApiError(
      `PDF 解析失败：${String(error.message || error).slice(0, 120)}`,
      422,
      "PDF_PARSE_FAILED",
    );
  }

  const text = normalizeText(parsed.text);
  if (!text || text.length < 20) {
    throw new ApiError(
      "这份 PDF 没有可读取的文字层，可能是扫描版。请先 OCR，或接入图片 OCR 流程。",
      422,
      "NO_TEXT_LAYER",
    );
  }
  return { text, pages: parsed.numpages || 0, warning: "" };
}

function stripJsonFence(raw) {
  const value = String(raw || "").trim();
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : value;
  const first = body.search(/[\[{]/);
  const last = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  if (first >= 0 && last > first) return body.slice(first, last + 1);
  return body;
}

function repairJsonControls(value) {
  let output = "";
  let inString = false;
  let escaped = false;
  for (const char of value) {
    if (inString) {
      if (escaped) {
        output += char;
        escaped = false;
        continue;
      }
      if (char === "\\") {
        output += char;
        escaped = true;
        continue;
      }
      if (char === '"') {
        output += char;
        inString = false;
        continue;
      }
      const code = char.charCodeAt(0);
      if (code < 0x20) {
        if (char === "\n") output += "\\n";
        else if (char === "\r") output += "\\r";
        else if (char === "\t") output += "\\t";
        else output += `\\u${code.toString(16).padStart(4, "0")}`;
        continue;
      }
      output += char;
      continue;
    }
    if (char === '"') inString = true;
    output += char;
  }
  return output;
}

function parseJsonLoose(raw) {
  const cleaned = stripJsonFence(raw);
  const repaired = repairJsonControls(cleaned).replace(/,\s*([}\]])/g, "$1");
  const candidates = [cleaned, repairJsonControls(cleaned), repaired];
  if (jsonrepair) {
    for (const source of [cleaned, repaired]) {
      try {
        candidates.push(jsonrepair(source));
      } catch {
        // jsonrepair may reject unrecoverable/truncated input; try next.
      }
    }
  }
  let lastError;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("JSON 解析失败");
}

function parseTreeJson(raw) {
  let parsed;
  try {
    parsed = parseJsonLoose(raw);
  } catch (error) {
    throw new ApiError(
      `模型没有返回合法 JSON：${String(error.message || error).slice(0, 120)}`,
      502,
      "MODEL_BAD_JSON",
    );
  }
  if (parsed && Array.isArray(parsed.nodes)) return parsed;
  if (Array.isArray(parsed)) return { title: "知识树", nodes: parsed };
  throw new ApiError("模型返回的 JSON 缺少 nodes 数组", 502, "MODEL_BAD_JSON");
}

function normalizeTree(tree) {
  const source = Array.isArray(tree) ? tree : tree.nodes;
  const nodes = [];
  const byName = new Map();

  for (const [index, item] of (source || []).entries()) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim().slice(0, 100);
    if (!name) continue;
    const level = Math.max(
      1,
      Math.min(5, Math.round(Number(item.level) || 1)),
    );
    const id = String(item.id || `n_${index + 1}`).slice(0, 80);
    const parentName = String(item.parent_name || item.parentName || "").trim();
    const parent = parentName ? byName.get(parentName) : null;
    const node = {
      id,
      parent_id: item.parent_id || parent?.id || null,
      name,
      level,
      type:
        item.type === "chapter" ||
        item.type === "section" ||
        item.type === "point"
          ? item.type
          : level === 1
            ? "chapter"
            : level === 2
              ? "section"
              : "point",
      summary: String(item.summary || item.note || "").slice(0, 1000),
      definition: String(item.definition || "").slice(0, 4000),
      properties: Array.isArray(item.properties)
        ? item.properties.filter((x) => typeof x === "string").slice(0, 20)
        : [],
      theorems: Array.isArray(item.theorems)
        ? item.theorems.filter((x) => typeof x === "string").slice(0, 20)
        : [],
      formulas: Array.isArray(item.formulas)
        ? item.formulas.filter((x) => typeof x === "string").slice(0, 20)
        : [],
      examples: Array.isArray(item.examples)
        ? item.examples.slice(0, 10)
        : [],
    };
    nodes.push(node);
    byName.set(name, node);
  }

  if (nodes.length === 0) {
    throw new ApiError("模型没有生成任何知识点", 502, "EMPTY_TREE");
  }
  return {
    title: String(tree.title || "课程知识树").slice(0, 120),
    summary: String(tree.summary || "").slice(0, 2000),
    nodes,
  };
}

async function callDeepSeek(text) {
  if (!DEEPSEEK_API_KEY) {
    throw new ApiError(
      "云函数缺少 DEEPSEEK_API_KEY 环境变量",
      500,
      "NO_DEEPSEEK_KEY",
    );
  }

  const clipped = text.slice(0, MAX_TEXT);
  const prompt = `你是课程知识结构抽取器。根据下面的课程文本生成知识树。

要求：
1. 只返回 JSON，不要代码围栏，不要解释。
2. 结构：
{
  "title": "课程名",
  "summary": "一句话概括",
  "nodes": [
    {
      "id": "n1",
      "parent_id": null,
      "parent_name": null,
      "name": "节点名",
      "level": 1,
      "type": "chapter",
      "summary": "简短说明",
      "definition": "定义，没有就留空",
      "properties": [],
      "theorems": [],
      "formulas": [],
      "examples": []
    }
  ]
}
3. level 1/2/3 分别对应章/节/知识点，type 只能是 chapter、section、point。
4. 不要编造原文没有的公式或定理；公式只使用 $...$ 或 $$...$$。
5. 保留原文中的章节编号。

课程文本：
${clipped}`;

  let response;
  try {
    response = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: [
          {
            role: "system",
            content:
              "你是严谨的课程知识结构抽取器，只输出合法 JSON，不输出 Markdown 代码围栏。",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.1,
        max_tokens: 4096,
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch (error) {
    throw new ApiError(
      `调用 DeepSeek 失败：${String(error.message || error).slice(0, 160)}`,
      502,
      "DEEPSEEK_NETWORK",
    );
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new ApiError(
      `DeepSeek 返回 ${response.status}：${detail.slice(0, 180)}`,
      502,
      "DEEPSEEK_HTTP",
    );
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw new ApiError("DeepSeek 返回内容为空", 502, "DEEPSEEK_EMPTY");
  }
  return {
    tree: normalizeTree(parseTreeJson(content)),
    truncated: text.length > MAX_TEXT,
    originalChars: text.length,
  };
}

async function createTask({ fileID, fileName, mimeType, text, pages, warning }) {
  const result = await db.collection(TASKS).add({
    data: {
      status: "pending",
      stage: "queued",
      fileID,
      fileName,
      mimeType,
      text: text.slice(0, 200000),
      pages: pages || 0,
      warning: warning || "",
      result: null,
      error: "",
      createdAt: db.serverDate(),
      updatedAt: db.serverDate(),
    },
  });
  return result.id;
}

async function getTask(taskId) {
  if (!taskId) {
    throw new ApiError("缺少 taskId", 400, "NO_TASK_ID");
  }
  const result = await db.collection(TASKS).doc(taskId).get();
  const task = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!task) {
    throw new ApiError("任务不存在", 404, "TASK_NOT_FOUND");
  }
  return {
    taskId,
    status: task.status,
    stage: task.stage,
    result: task.result || null,
    error: task.error || "",
    warning: task.warning || "",
    pages: task.pages || 0,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function asText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeGrade(raw) {
  const record = raw && typeof raw === "object" ? raw : {};
  const items = (Array.isArray(record.items) ? record.items : [])
    .slice(0, 40)
    .map((item, index) => {
      const row = item && typeof item === "object" ? item : {};
      return {
        number: asText(row.number) || String(index + 1),
        question: asText(row.question),
        studentAnswer: asText(row.studentAnswer),
        correctAnswer: asText(row.correctAnswer),
        correct: row.correct === true,
        comment: asText(row.comment),
        knowledgePoint: asText(row.knowledgePoint),
      };
    })
    .filter((item) => item.question || item.studentAnswer);

  if (items.length === 0 && !asText(record.summary)) {
    throw new ApiError(
      "AI 没有识别出作业内容，请换一张更清晰、正对镜头的照片。",
      502,
      "EMPTY_GRADE",
    );
  }

  const correctCount = items.filter((item) => item.correct).length;
  const wrongCount = items.length - correctCount;
  const allItemsCorrect =
    items.length > 0 && items.every((item) => item.correct);
  const hasFlag =
    typeof record.fully_correct === "boolean" ||
    typeof record.fullyCorrect === "boolean";
  const modelFullyCorrect =
    record.fully_correct === true || record.fullyCorrect === true;
  const fullyCorrect =
    items.length > 0 &&
    (hasFlag ? modelFullyCorrect && allItemsCorrect : allItemsCorrect);
  const score = fullyCorrect
    ? 100
    : Math.round(
        clampNumber(
          asNumber(record.score, -1) >= 0
            ? asNumber(record.score, -1)
            : items.length > 0
              ? (correctCount / items.length) * 100
              : 0,
          0,
          100,
        ),
      );
  const baseSummary =
    asText(record.summary) ||
    (fullyCorrect
      ? "回答完全正确，所有题目的最终结果和关键步骤均正确。"
      : `共识别 ${items.length} 道题，正确 ${correctCount} 道，错误 ${wrongCount} 道。`);

  return {
    summary: fullyCorrect
      ? baseSummary.includes("完全正确")
        ? baseSummary
        : `回答完全正确。${baseSummary}`
      : baseSummary,
    score,
    correctCount,
    wrongCount,
    fullyCorrect,
    items,
    advice: asText(record.advice),
  };
}

async function callVisionJson(
  prompt,
  imageDataUrl,
  systemPrompt = "你是一位严谨的阅卷老师，逐题识别、逐题判断。只输出 JSON。",
) {
  if (!VISION_API_KEY) {
    throw new ApiError(
      "云函数缺少 VISION_API_KEY（或 DASHSCOPE_API_KEY）环境变量",
      500,
      "NO_VISION_KEY",
    );
  }
  const base = VISION_BASE_URL.replace(/\/+$/, "");
  const url = base.endsWith("/chat/completions")
    ? base
    : `${base}/chat/completions`;

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${VISION_API_KEY}`,
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        messages: [
          {
            role: "system",
            content: systemPrompt,
          },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: { url: imageDataUrl, detail: "high" },
              },
            ],
          },
        ],
        temperature: 0.1,
        max_tokens: 8000,
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch (error) {
    throw new ApiError(
      `调用视觉模型失败：${String(error.message || error).slice(0, 160)}`,
      502,
      "VISION_NETWORK",
    );
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new ApiError(
      `视觉模型返回 ${response.status}：${detail.slice(0, 180)}`,
      502,
      "VISION_HTTP",
    );
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw new ApiError("视觉模型返回内容为空", 502, "VISION_EMPTY");
  }

  const cleaned = String(content)
    .replace(/```(?:json)?\s*([\s\S]*?)```/i, "$1")
    .trim();
  let parsed;
  try {
    parsed = parseJsonLoose(cleaned);
  } catch (error) {
    // qwen 偶尔会漏逗号/少引号，jsonrepair 也修不了时，交给文本模型
    // 只做一次“格式修复”，不重新看图，避免影响正常链路。
    try {
      parsed = await repairJsonWithText(cleaned);
    } catch {
      parsed = null;
    }
    if (!parsed) {
      throw new ApiError(
        `视觉模型没有返回合法 JSON：${String(error.message || error).slice(0, 120)}`,
        502,
        "VISION_BAD_JSON",
      );
    }
  }
  return parsed;
}

async function repairJsonWithText(raw) {
  const clipped = String(raw || "").slice(0, 14000);
  return deepSeekJson(
    "你是严格的 JSON 修复器。你的唯一任务是把用户给出的内容改成合法 JSON。",
    `请把下面的内容修复成合法 JSON。保留原有字段、文字和数值，只修正 JSON 语法；不要解释，不要输出 Markdown，不要新增事实。\n\n<待修复内容>\n${clipped}\n</待修复内容>`,
    { temperature: 0, maxTokens: 8000 },
  );
}

function buildGradePrompt(subject) {
  return `你是一位认真负责的阅卷老师。图片是一页学生作业${subject ? `，科目：${subject}` : ""}。

请先判断整页解答是否 100% 完全正确：
- 只有所有题目的最终答案、关键步骤、必要过程都正确，才可设 fully_correct=true；
- 有任何一题答案错误、关键步骤缺失或无法辨认，fully_correct=false；
- fully_correct=true 时 score 必须为 100，summary 必须明确写“回答完全正确”。

然后逐题完成：
1. 识别题号、题目、学生答案。
2. 判断该题最终结果是否正确；关键步骤缺失可在 comment 提醒，但 correct 以最终结果为准。
3. 给出正确答案与简要批注。
4. 识别题目对应的知识点。

只返回一个 JSON 对象，不要 Markdown 代码块：
{
  "fully_correct": false,
  "summary": "这页作业的整体情况，80 字以内；全对时必须包含“回答完全正确”",
  "score": 0,
  "items": [
    {
      "number": "1",
      "question": "题目文字",
      "studentAnswer": "学生写的答案",
      "correctAnswer": "正确答案",
      "correct": true,
      "comment": "批注或纠错说明",
      "knowledgePoint": "对应知识点"
    }
  ],
  "advice": "下一步的订正或复习建议"
}

score 为 0～100 的整页得分。看不清的题 correct=false，并在 comment 说明。`;
}

async function deepSeekJson(system, user, options = {}) {
  if (!DEEPSEEK_API_KEY) {
    throw new ApiError(
      "云函数缺少 DEEPSEEK_API_KEY 环境变量",
      500,
      "NO_DEEPSEEK_KEY",
    );
  }
  let response;
  try {
    response = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: options.temperature ?? 0.3,
        max_tokens: options.maxTokens ?? 3000,
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch (error) {
    throw new ApiError(
      `调用 DeepSeek 失败：${String(error.message || error).slice(0, 160)}`,
      502,
      "DEEPSEEK_NETWORK",
    );
  }
  if (!response.ok) {
    const detail = await response.text();
    throw new ApiError(
      `DeepSeek 返回 ${response.status}：${detail.slice(0, 180)}`,
      502,
      "DEEPSEEK_HTTP",
    );
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw new ApiError("DeepSeek 返回内容为空", 502, "DEEPSEEK_EMPTY");
  }
  const cleaned = String(content)
    .replace(/```(?:json)?\s*([\s\S]*?)```/i, "$1")
    .trim();
  try {
    return parseJsonLoose(cleaned);
  } catch (error) {
    throw new ApiError(
      `模型没有返回合法 JSON：${String(error.message || error).slice(0, 120)}`,
      502,
      "MODEL_BAD_JSON",
    );
  }
}

function buildQuestionPrompt(nodeName, path, examples) {
  return `你是命题老师。请围绕知识点「${nodeName}」现场编写一道全新的练习题。
知识路径：${(path || []).join(" > ") || nodeName}
已有例题（不要重复）：
${(examples || []).length ? examples.map((item) => `- ${item}`).join("\n") : "无"}

只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字）：
{
  "question": "完整题目，条件充分，难度中等",
  "answer": "完整答案与关键步骤，可用 LaTeX",
  "hint": "一句不直接泄露答案的提示",
  "knowledgePoint": "${nodeName}"
}
使用中文，题目必须可独立求解。`;
}

function buildExplainPrompt(nodeName, path, extraQuestion) {
  return `你是一位耐心、善于启发学生的全科导师。请围绕知识点「${nodeName}」进行讲解。
知识路径：${(path || []).length ? path.join(" > ") : nodeName}
学生额外关注：${extraQuestion || "无，请系统讲解这个知识点"}

请只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "answer": "用 Markdown 写的讲解，包含核心定义、直觉理解、关键公式或规则、一个易错点。控制在 500 字内。",
  "keyPoints": ["3～5 条必须掌握的关键点"],
  "example": "一道与知识点高度相关、难度适中的例题及完整解析（Markdown）",
  "similarQuestions": [
    {"question":"一道相似练习题","hint":"解题提示","answer":"简要答案与关键步骤"}
  ]
}
similarQuestions 请给 2～3 道，难度循序渐进。所有内容使用中文。`;
}

async function questionRequest(body) {
  const node = asText(body.node).slice(0, 100);
  const path = Array.isArray(body.path)
    ? body.path.filter((item) => typeof item === "string").slice(0, 10)
    : [];
  const examples = Array.isArray(body.examples)
    ? body.examples.filter((item) => typeof item === "string").slice(0, 5)
    : [];
  if (!node) throw new ApiError("请先选择一个知识点", 400, "NO_NODE");

  const record = await deepSeekJson(
    "你是一位擅长因材施教的命题老师。严格输出 JSON，不要 Markdown 代码围栏。",
    buildQuestionPrompt(node, path, examples),
    { temperature: 0.6, maxTokens: 2200 },
  );
  const question = asText(record.question);
  const answer = asText(record.answer);
  if (!question || !answer) {
    throw new ApiError("AI 没有生成完整题目，请重试", 502, "EMPTY_QUESTION");
  }
  return reply(200, {
    data: {
      question,
      answer,
      hint: asText(record.hint),
      knowledgePoint: node,
    },
    model: DEEPSEEK_MODEL,
  });
}

async function explainRequest(body) {
  const node = asText(body.node).slice(0, 80);
  const path = Array.isArray(body.path)
    ? body.path.filter((item) => typeof item === "string").slice(0, 10)
    : [];
  const question = asText(body.question).slice(0, 500);
  if (!node) throw new ApiError("请先选择一个知识点", 400, "NO_NODE");

  const record = await deepSeekJson(
    "你是一位善于把复杂概念讲清楚的老师。严格输出 JSON，不要使用 Markdown 代码围栏。",
    buildExplainPrompt(node, path, question),
    { temperature: 0.35, maxTokens: 3200 },
  );
  const answer = asText(record.answer);
  if (!answer) {
    throw new ApiError("模型没有给出有效讲解，请重试", 502, "EMPTY_EXPLANATION");
  }
  const similarQuestions = (Array.isArray(record.similarQuestions)
    ? record.similarQuestions
    : []
  )
    .slice(0, 3)
    .map((item) => ({
      question: asText(item?.question),
      hint: asText(item?.hint),
      answer: asText(item?.answer),
    }))
    .filter((item) => item.question);

  return reply(200, {
    data: {
      answer,
      keyPoints: Array.isArray(record.keyPoints)
        ? record.keyPoints.filter((item) => typeof item === "string").slice(0, 6)
        : [],
      example: asText(record.example),
      similarQuestions,
    },
    model: DEEPSEEK_MODEL,
  });
}

async function pingRequest(body) {
  if (!DEEPSEEK_API_KEY) {
    throw new ApiError("云函数缺少 DEEPSEEK_API_KEY", 500, "NO_DEEPSEEK_KEY");
  }
  const requestedModel = DEEPSEEK_MODEL;
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: requestedModel,
        messages: [
          {
            role: "user",
            content: "这是一次连通性测试。请只回复两个字符：OK",
          },
        ],
        temperature: 0,
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(35000),
    });
  } catch (error) {
    throw new ApiError(
      `连通性测试失败：${String(error.message || error).slice(0, 160)}`,
      502,
      "PING_NETWORK",
    );
  }
  if (!response.ok) {
    const detail = await response.text();
    throw new ApiError(
      `模型返回 ${response.status}：${detail.slice(0, 180)}`,
      502,
      "PING_HTTP",
    );
  }
  const payload = await response.json();
  const text = payload?.choices?.[0]?.message?.content || "";
  return reply(200, {
    data: {
      ok: true,
      latency: Date.now() - startedAt,
      reply: String(text).slice(0, 40),
      model: requestedModel,
    },
  });
}

function buildSolvePrompt() {
  return `你是一位严谨的全科老师。图片中是一道题目，可能包含学生的手写作答。

请完成：
1. 准确识别题目文字（如有手写条件也一并识别）。
2. 独立、完整地解出这道题，写出标准答案与关键步骤。
3. 判断它考查的知识点与难度。

只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字）：
{
  "question": "识别出的完整题目",
  "answer": "标准答案与完整解题过程，使用 Markdown，可用 LaTeX",
  "knowledgePoint": "最直接对应的知识点名称",
  "difficulty": "基础 / 中等 / 较难"
}
不要评价学生的对错，这一步只负责给出可信的标准答案。`;
}

function buildDiagnosePrompt(standardAnswer, questionText) {
  return `你是一位经验丰富、诊断细致的阅卷老师。图片中是一道错题，可能包含印刷题目和学生的作答/草稿。请结合图片与标准答案，找出学生「具体在哪一步算错或卡壳」。

题目文字（可能为空，以图片为准）：
${questionText || "未提供，请从图片中读取"}

标准答案：
${standardAnswer}

请逐行检查学生的过程，不要只给最终答案。只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "summary": "一句话诊断，指出最核心的问题",
  "errorType": "从以下选一个：计算粗心 / 概念不清 / 审题偏差 / 公式误用 / 步骤跳步 / 方法选择错误 / 知识迁移不足",
  "whereStuck": "学生具体卡在哪一步、为什么卡住（尽量引用其写法）",
  "steps": [
    {"step":"第 1 步：……","status":"correct|wrong|stuck","comment":"这一步的判断依据或纠错"}
  ],
  "annotations": [
    {"x":50,"y":40,"label":"这里符号漏了负号","severity":"high|medium|low"}
  ],
  "correctSolution": ["按步骤写出的正确解法，每项一步"],
  "advice": "给学生的可执行改进建议，1～2 句"
}

annotations 的 x、y 是相对于图片左上角的百分比（0～100），只标注你能在图片中定位的位置，最多 5 条；无法定位就返回空数组。`;
}

async function imageDataFromFile(fileID, mimeType, downloadUrl) {
  if (!fileID || !/^cloud:\/\//i.test(fileID)) {
    throw new ApiError("fileID 缺失或格式不正确", 400, "BAD_FILE_ID");
  }
  const buffer = await downloadFile(fileID, downloadUrl);
  if (buffer.length > 8 * 1024 * 1024) {
    throw new ApiError("图片超过 8MB，请压缩后重试", 413, "IMAGE_TOO_LARGE");
  }
  if (mimeType && !String(mimeType).startsWith("image/")) {
    throw new ApiError("这个接口需要图片文件", 415, "NOT_IMAGE");
  }
  const mime = mimeType || "image/jpeg";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

async function solveRequest(body) {
  const image = await imageDataFromFile(
    String(body.fileID || "").trim(),
    String(body.mimeType || "").trim(),
    String(body.downloadUrl || "").trim(),
  );
  const parsed = await callVisionJson(
    buildSolvePrompt(),
    image,
    "你是一位严谨的全科老师，只负责正确解题与识别题目。只输出 JSON。",
  );
  const answer = asText(parsed.answer);
  if (!answer) {
    throw new ApiError(
      "模型没有生成有效标准答案，请换一张更清晰的图片重试",
      502,
      "EMPTY_ANSWER",
    );
  }
  return reply(200, {
    data: {
      question: asText(parsed.question),
      answer,
      knowledgePoint: asText(parsed.knowledgePoint),
      difficulty: asText(parsed.difficulty) || "未标注",
    },
    model: VISION_MODEL,
  });
}

function normalizeDiagnosisStatus(value) {
  return value === "correct" || value === "wrong" || value === "stuck"
    ? value
    : "stuck";
}

function normalizeDiagnosis(raw) {
  const summary = asText(raw.summary);
  if (!summary) {
    throw new ApiError(
      "模型没有返回有效的错题诊断，请换一张更清晰的图片重试",
      502,
      "EMPTY_DIAGNOSIS",
    );
  }
  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .slice(0, 14)
    .map((item) => ({
      step: asText(item?.step),
      status: normalizeDiagnosisStatus(item?.status),
      comment: asText(item?.comment),
    }))
    .filter((item) => item.step);
  const annotations = (Array.isArray(raw.annotations) ? raw.annotations : [])
    .slice(0, 6)
    .map((item) => {
      const x = asNumber(item?.x, 50);
      const y = asNumber(item?.y, 50);
      return {
        x: Math.round(clampNumber(x > 0 && x <= 1 ? x * 100 : x, 2, 98)),
        y: Math.round(clampNumber(y > 0 && y <= 1 ? y * 100 : y, 2, 98)),
        label: asText(item?.label).slice(0, 120),
        severity:
          item?.severity === "high" || item?.severity === "low"
            ? item.severity
            : "medium",
      };
    })
    .filter((item) => item.label);
  return {
    summary,
    errorType: asText(raw.errorType) || "待进一步判断",
    whereStuck: asText(raw.whereStuck),
    steps,
    annotations,
    correctSolution: (Array.isArray(raw.correctSolution)
      ? raw.correctSolution
      : []
    )
      .filter((item) => typeof item === "string")
      .slice(0, 12),
    advice: asText(raw.advice),
  };
}

async function diagnoseRequest(body) {
  const standardAnswer = asText(body.standardAnswer).slice(0, 8000);
  if (!standardAnswer) {
    throw new ApiError(
      "请填写标准答案，AI 需要以此为参考定位错误步骤",
      400,
      "NO_STANDARD_ANSWER",
    );
  }
  const image = await imageDataFromFile(
    String(body.fileID || "").trim(),
    String(body.mimeType || "").trim(),
    String(body.downloadUrl || "").trim(),
  );
  const parsed = await callVisionJson(
    buildDiagnosePrompt(standardAnswer, asText(body.question).slice(0, 4000)),
    image,
    "你是一位严谨的阅卷老师，擅长从学生的手写步骤中定位第一处错误。只输出 JSON。",
  );
  return reply(200, {
    data: normalizeDiagnosis(parsed),
    model: VISION_MODEL,
  });
}

const REPORT_DIMENSIONS = [
  { key: "calculation", name: "计算严谨" },
  { key: "concept", name: "概念理解" },
  { key: "reading", name: "审题提取" },
  { key: "procedure", name: "步骤规范" },
  { key: "transfer", name: "迁移应用" },
];

function digestMistakes(mistakes) {
  const lines = [];
  (Array.isArray(mistakes) ? mistakes : []).slice(0, 30).forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const diagnosis = item.diagnosis || {};
    if (!diagnosis.summary && !diagnosis.errorType) return;
    const steps = Array.isArray(diagnosis.steps)
      ? diagnosis.steps.slice(0, 6).map((step) => `${step.step}（${step.comment}）`).join("；")
      : "";
    lines.push(`【错题 ${index + 1}】
题目：${asText(item.question).slice(0, 500) || "以图片为准"}
标准答案：${asText(item.standardAnswer).slice(0, 500)}
错误类型：${asText(diagnosis.errorType)}
诊断：${asText(diagnosis.summary)}
卡点：${asText(diagnosis.whereStuck)}
关键步骤：${steps.slice(0, 1000)}`);
  });
  return {
    digest: lines.join("\n\n").slice(0, 22000),
    count: lines.length,
  };
}

function normalizeReport(raw) {
  const summary = asText(raw.summary);
  if (!summary) {
    throw new ApiError("模型没有生成有效报告，请重试", 502, "EMPTY_REPORT");
  }
  const dimensionsRaw = Array.isArray(raw.dimensions) ? raw.dimensions : [];
  const dimensions = [];
  for (const definition of REPORT_DIMENSIONS) {
    const found = dimensionsRaw.find((item) => {
      return (
        asText(item?.key).toLowerCase() === definition.key ||
        asText(item?.name).includes(definition.name.slice(0, 2))
      );
    });
    if (!found) continue;
    dimensions.push({
      key: definition.key,
      name: definition.name,
      score: Math.round(clampNumber(asNumber(found.score, 0), 0, 100)),
      comment: asText(found.comment),
    });
  }
  if (dimensions.length < 5) {
    throw new ApiError(
      "模型返回的能力维度不完整，请重新生成一次",
      502,
      "INCOMPLETE_REPORT",
    );
  }
  const plan = (Array.isArray(raw.plan) ? raw.plan : [])
    .slice(0, 5)
    .map((item) => ({
      title: asText(item?.title),
      detail: asText(item?.detail),
    }))
    .filter((item) => item.title && item.detail);
  return {
    summary,
    longReport: asText(raw.longReport) || asText(raw.long_report) || summary,
    dimensions,
    patterns: Array.isArray(raw.patterns)
      ? raw.patterns.filter((item) => typeof item === "string").slice(0, 6)
      : [],
    suggestions: Array.isArray(raw.suggestions)
      ? raw.suggestions.filter((item) => typeof item === "string").slice(0, 8)
      : [],
    plan,
    encouragement: asText(raw.encouragement),
    createdAt: new Date().toISOString(),
  };
}

async function reportRequest(body) {
  const mistakes = Array.isArray(body.mistakes) ? body.mistakes : [];
  if (mistakes.length === 0) {
    throw new ApiError("错题本还是空的，请先录入并分析至少一道错题", 400, "NO_MISTAKES");
  }
  const { digest, count } = digestMistakes(mistakes);
  if (count === 0) {
    throw new ApiError("没有可用于分析的错题诊断，请先完成错题分析", 400, "NO_DIAGNOSIS");
  }
  const knowledgeCount = Math.max(0, Math.min(1000, asNumber(body.knowledgeCount, 0)));

  const prompt = `你是一位学习科学教练。请根据学生的真实错题诊断记录，生成一份个性化的学情分析报告。不要泛泛而谈，必须引用记录中的具体表现。

学生数据：
- 已记录错题：${count} 道
- 知识树节点：${knowledgeCount} 个
- 错题诊断摘要：
${digest}

请只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "summary": "120 字以内的整体判断，指出优势与最需要补的短板",
  "longReport": "500～800 字的长文报告，使用 Markdown。必须包含小节：## 学习优势、## 计算粗心、## 概念不清、## 题型掌握、## 下一步建议。引用具体错题证据，不要空话。",
  "dimensions": [
    {"key":"calculation","name":"计算严谨","score":72,"comment":"结合错题证据的具体评价"},
    {"key":"concept","name":"概念理解","score":80,"comment":"……"},
    {"key":"reading","name":"审题提取","score":65,"comment":"……"},
    {"key":"procedure","name":"步骤规范","score":75,"comment":"……"},
    {"key":"transfer","name":"迁移应用","score":60,"comment":"……"}
  ],
  "patterns": ["重复出现的错误习惯或思维模式，2～4 条"],
  "suggestions": ["具体、可执行的改进建议，3～5 条"],
  "plan": [
    {"title":"未来 7 天行动","detail":"具体到每天做什么、做多少"}
  ],
  "encouragement": "一句真诚、不空洞的鼓励"
}

score 为 0～100，越高表示该维度越强。必须包含且只包含上述 5 个维度，顺序保持一致。所有内容使用中文。`;

  const raw = await deepSeekJson(
    "你是一位基于证据说话的学习教练。不要编造学生数据，只分析给定记录。严格输出 JSON。",
    prompt,
    { temperature: 0.35, maxTokens: 4000 },
  );
  return reply(200, { data: normalizeReport(raw), model: DEEPSEEK_MODEL });
}

function buildKnowledgeSystemPrompt() {
  return `你是一位严谨的课程知识结构分析专家。请从学习资料中提取「章节」和「知识点」，并建立父子关系。

必须遵守：
1. 只返回一个 JSON 数组，不要 Markdown 代码块，不要解释。
2. 每个对象必须且只能包含 id、name、parent_id 三个字段。
3. id 用简短英文字符串，本批次唯一；parent_id 指向父节点 id，顶级为 null。
4. 保留资料中的层级关系，优先提取章、节、小节、核心概念、定理、方法。
5. name 精炼准确，2～30 个汉字，不包含页码、页眉、广告。
6. 不编造资料中不存在的内容；最多 80 个节点。

示例：
[{"id":"c1","name":"第一章 函数与极限","parent_id":null},{"id":"k1","name":"函数的概念","parent_id":"c1"}]`;
}

function buildKnowledgePrompt(text, part, total) {
  return `下面是学习资料${total > 1 ? `的第 ${part}/${total} 部分` : ""}。请提取其中真实的章节与知识点结构。

<资料>
${text}
</资料>

请严格按系统要求返回 JSON 数组。`;
}

function splitKnowledgeText(text) {
  const maxChars = 36000;
  const chunkSize = 12000;
  const maxChunks = 3;
  const combined = text.slice(0, maxChars);
  const chunks = [];
  let cursor = 0;
  while (cursor < combined.length && chunks.length < maxChunks) {
    let end = Math.min(combined.length, cursor + chunkSize);
    if (end < combined.length) {
      const slice = combined.slice(cursor, end);
      const paragraph = slice.lastIndexOf("\n\n");
      const sentence = Math.max(
        slice.lastIndexOf("。"),
        slice.lastIndexOf("！"),
        slice.lastIndexOf("？"),
      );
      const breakAt = Math.max(paragraph, sentence);
      if (breakAt > chunkSize * 0.55) end = cursor + breakAt + 1;
    }
    const chunk = combined.slice(cursor, end).trim();
    if (chunk) chunks.push(chunk);
    cursor = end;
  }
  return { chunks, truncated: cursor < text.length };
}

function normalizeWorkspaceNodes(input) {
  const source = Array.isArray(input) ? input : [];
  const nodes = [];
  const byOldId = new Map();
  for (const [index, item] of source.entries()) {
    const name = asText(item?.name).slice(0, 100);
    if (!name) continue;
    const oldId = asText(item?.id) || `n_${index + 1}`;
    const id = `ws_${oldId}`.slice(0, 80);
    const node = {
      id,
      name,
      parent_id: null,
      type: "knowledge",
      note: asText(item?.note) || undefined,
      structureType: undefined,
    };
    byOldId.set(oldId, node);
    nodes.push(node);
  }
  for (const item of source) {
    const oldId = asText(item?.id) || "";
    const node = byOldId.get(oldId);
    if (!node) continue;
    const oldParent = asText(item?.parent_id);
    node.parent_id = oldParent ? byOldId.get(oldParent)?.id || null : null;
  }
  return nodes.slice(0, 220);
}

async function callVisionText(prompt, imageDataUrl) {
  if (!VISION_API_KEY) {
    throw new ApiError(
      "云函数缺少 VISION_API_KEY，无法对图片做 OCR",
      500,
      "NO_VISION_KEY",
    );
  }
  const base = VISION_BASE_URL.replace(/\/+$/, "");
  const url = base.endsWith("/chat/completions")
    ? base
    : `${base}/chat/completions`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${VISION_API_KEY}`,
    },
    body: JSON.stringify({
      model: VISION_MODEL,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "你是 OCR 引擎。只输出图片中的文字，保留标题和层级；不要解释。",
            },
            {
              type: "image_url",
              image_url: { url: imageDataUrl, detail: "high" },
            },
          ],
        },
      ],
      temperature: 0,
      max_tokens: 6000,
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new ApiError(
      `图片 OCR 失败（${response.status}）：${detail.slice(0, 160)}`,
      502,
      "VISION_OCR_HTTP",
    );
  }
  const payload = await response.json();
  return asText(payload?.choices?.[0]?.message?.content);
}

async function workspaceRequest(body) {
  const files = Array.isArray(body.files) ? body.files.slice(0, 10) : [];
  if (files.length === 0) {
    throw new ApiError("没有上传资料", 400, "NO_FILES");
  }

  const sources = [];
  const textParts = [];
  for (const file of files) {
    const fileID = String(file.fileID || "").trim();
    const fileName = asText(file.fileName).slice(0, 200);
    const mimeType = asText(file.mimeType);
    const buffer = await downloadFile(fileID, asText(file.downloadUrl));
    if (buffer.length > 25 * 1024 * 1024) {
      throw new ApiError(`${fileName || "文件"}超过 25MB`, 413, "FILE_TOO_LARGE");
    }

    if (mimeType === "application/pdf" || /\.pdf$/i.test(fileName)) {
      let parsed;
      try {
        parsed = await pdf(buffer);
      } catch (error) {
        throw new ApiError(
          `PDF 解析失败：${String(error.message || error).slice(0, 120)}`,
          422,
          "PDF_PARSE_FAILED",
        );
      }
      const text = normalizeText(parsed.text);
      if (text.length < 20) {
        throw new ApiError(
          `${fileName || "PDF"} 没有文字层，扫描版请先 OCR`,
          422,
          "NO_TEXT_LAYER",
        );
      }
      textParts.push(text);
      sources.push({
        fileName,
        kind: "pdf",
        chars: text.length,
        method: "pdf-text",
      });
    } else if (mimeType.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName)) {
      let text = normalizeText(file.ocrText);
      let method = "client-ocr";
      if (!text) {
        const dataUrl = `data:${mimeType || "image/jpeg"};base64,${buffer.toString("base64")}`;
        text = normalizeText(await callVisionText("", dataUrl));
        method = "vision-ocr";
      }
      if (!text) {
        throw new ApiError(
          `${fileName || "图片"}没有识别到文字`,
          422,
          "EMPTY_IMAGE_TEXT",
        );
      }
      textParts.push(text);
      sources.push({
        fileName,
        kind: "image",
        chars: text.length,
        method,
      });
    } else {
      throw new ApiError(`不支持的资料类型：${fileName}`, 415, "UNSUPPORTED_FILE");
    }
  }

  const combined = textParts.join("\n\n");
  const { chunks, truncated } = splitKnowledgeText(combined);
  if (chunks.length === 0) {
    throw new ApiError("没有可用于分析的文字", 422, "NO_TEXT");
  }

  const allNodes = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const raw = await deepSeekJson(
      buildKnowledgeSystemPrompt(),
      buildKnowledgePrompt(chunks[index], index + 1, chunks.length),
      { temperature: 0.1, maxTokens: 5000 },
    );
    const array = Array.isArray(raw) ? raw : raw?.nodes || raw?.data || [];
    allNodes.push(...normalizeWorkspaceNodes(array));
  }

  // 跨块去重，保留先出现的节点。
  const seen = new Set();
  const nodes = [];
  for (const node of allNodes) {
    const key = `${node.parent_id || "root"}:${node.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    nodes.push(node);
  }

  return reply(200, {
    data: {
      nodes,
      sources,
      model: DEEPSEEK_MODEL,
      truncated,
    },
    model: DEEPSEEK_MODEL,
  });
}

async function gradeRequest(body) {  const fileID = String(body.fileID || "").trim();
  const fileName = String(body.fileName || "").trim().slice(0, 200);
  const mimeType = String(body.mimeType || "").trim();
  const subject = String(body.subject || "").trim().slice(0, 60);

  if (!fileID || !/^cloud:\/\//i.test(fileID)) {
    throw new ApiError("fileID 缺失或格式不正确", 400, "BAD_FILE_ID");
  }
  if (mimeType && !String(mimeType).startsWith("image/")) {
    throw new ApiError("作业批改需要图片文件", 415, "NOT_IMAGE");
  }

  const buffer = await downloadFile(fileID, String(body.downloadUrl || "").trim());
  if (buffer.length > 8 * 1024 * 1024) {
    throw new ApiError("图片超过 8MB，请压缩后重试", 413, "IMAGE_TOO_LARGE");
  }
  const mime = mimeType || "image/jpeg";
  const imageDataUrl = `data:${mime};base64,${buffer.toString("base64")}`;
  const data = normalizeGrade(
    await callVisionJson(buildGradePrompt(subject), imageDataUrl),
  );
  return reply(200, { data, model: VISION_MODEL });
}

async function parseRequest(event) {
  const body = bodyOf(event);
  const fileID = String(body.fileID || "").trim();
  const fileName = String(body.fileName || "").trim().slice(0, 200);
  const mimeType = String(body.mimeType || "").trim().slice(0, 100);

  if (!fileID || !/^cloud:\/\//i.test(fileID)) {
    throw new ApiError("fileID 缺失或格式不正确", 400, "BAD_FILE_ID");
  }

  const buffer = await downloadFile(fileID, String(body.downloadUrl || "").trim());
  if (buffer.length > MAX_FILE_BYTES) {
    throw new ApiError("文件超过 25MB 限制", 413, "FILE_TOO_LARGE");
  }

  const extracted = await extractText({ buffer, fileName, mimeType });
  if (!extracted.text) {
    throw new ApiError(
      extracted.warning || "没有可解析的文字",
      422,
      "NO_TEXT_LAYER",
    );
  }

  if (extracted.text.length > SYNC_TEXT_LIMIT) {
    const taskId = await createTask({
      fileID,
      fileName,
      mimeType,
      text: extracted.text,
      pages: extracted.pages,
      warning: extracted.warning,
    });
    return reply(202, {
      status: "pending",
      taskId,
      message: "长文档已进入异步队列，请轮询 /task",
    });
  }

  const generated = await callDeepSeek(extracted.text);
  return reply(200, {
    status: "done",
    result: {
      ...generated.tree,
      pages: extracted.pages || 0,
      warning: extracted.warning || "",
      truncated: generated.truncated,
      originalChars: generated.originalChars,
    },
  });
}

async function processOnePending() {
  const pending = await db
    .collection(TASKS)
    .where({ status: "pending" })
    .orderBy("createdAt", "asc")
    .limit(1)
    .get();

  const task = pending.data?.[0];
  if (!task) return { processed: 0 };

  const doc = db.collection(TASKS).doc(task._id);
  await doc.update({
    data: {
      status: "processing",
      stage: "llm",
      updatedAt: db.serverDate(),
    },
  });

  try {
    const generated = await callDeepSeek(task.text || "");
    await doc.update({
      data: {
        status: "done",
        stage: "done",
        result: {
          ...generated.tree,
          pages: task.pages || 0,
          warning: task.warning || "",
          truncated: generated.truncated,
          originalChars: generated.originalChars,
        },
        error: "",
        updatedAt: db.serverDate(),
      },
    });
    return { processed: 1, taskId: task._id, status: "done" };
  } catch (error) {
    await doc.update({
      data: {
        status: "error",
        stage: "error",
        error: String(error.message || error).slice(0, 500),
        updatedAt: db.serverDate(),
      },
    });
    return { processed: 1, taskId: task._id, status: "error" };
  }
}

function routePath(path) {
  const value = String(path || "/");
  if (value === "/knowledge") return "/";
  if (value.startsWith("/knowledge/")) {
    return value.slice("/knowledge".length) || "/";
  }
  return value;
}

exports.main = async (event = {}) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: CORS_HEADERS, body: "" };
  }

  try {
    if (isTimer(event)) {
      return reply(200, await processOnePending());
    }

    const path = routePath(event.path);
    const method = String(event.httpMethod || "POST").toUpperCase();

    if (
      method === "GET" &&
      (path === "/" || path === "/health") &&
      !queryOf(event).taskId
    ) {
      return reply(200, {
        ok: true,
        service: "knowseq-api",
        version: FUNCTION_VERSION,
        routes: [
          "POST /knowledge (parse)",
          "POST /knowledge (grade)",
          "POST /knowledge (solve)",
          "POST /knowledge (diagnose)",
          "POST /knowledge (question)",
          "POST /knowledge (explain)",
          "POST /knowledge (report)",
          "POST /knowledge (ping)",
          "POST /knowledge (workspace)",
          "GET /knowledge?taskId=...",
        ],
      });
    }

    if (method === "GET" && (path.includes("task") || queryOf(event).taskId)) {
      return reply(200, await getTask(queryOf(event).taskId));
    }

    if (method !== "POST") {
      throw new ApiError("只支持 POST /parse 或 GET /task", 405, "METHOD");
    }

    if (
      path &&
      path !== "/" &&
      !path.includes("parse") &&
      !path.includes("knowseq-api")
    ) {
      throw new ApiError("未知接口路径", 404, "NOT_FOUND");
    }

    const body = bodyOf(event);
    if (body.action === "grade") {
      return await gradeRequest(body);
    }
    if (body.action === "solve") {
      return await solveRequest(body);
    }
    if (body.action === "diagnose") {
      return await diagnoseRequest(body);
    }
    if (body.action === "question") {
      return await questionRequest(body);
    }
    if (body.action === "explain") {
      return await explainRequest(body);
    }
    if (body.action === "ping") {
      return await pingRequest(body);
    }
    if (body.action === "report") {
      return await reportRequest(body);
    }
    if (body.action === "workspace") {
      return await workspaceRequest(body);
    }
    if (body.action && body.action !== "parse") {
      throw new ApiError(`未知 action：${body.action}`, 400, "UNKNOWN_ACTION");
    }
    return await parseRequest(event);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const message =
      error instanceof Error ? error.message : "云函数执行失败";
    console.error("[knowseq-api]", status, message);
    return reply(status, {
      error: message,
      code: error.code || "INTERNAL_ERROR",
      stack: String(error?.stack || "").slice(0, 4000),
    });
  }
};

/**
 * CloudBase 的“HTTP 云函数/Web 函数”运行时会用 node index.js 启动一个
 * 监听 9000 端口的 HTTP 服务，而不是直接调用 exports.main。
 * 这里同时兼容两种形态：
 *   - 事件型云函数：CloudBase 调用 exports.main
 *   - Web 函数：node index.js 启动本地 HTTP 服务
 */
async function requestToEvent(req) {
  const url = new URL(
    req.url || "/",
    `http://${req.headers.host || "127.0.0.1"}`,
  );
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) {
      throw new ApiError("请求体过大", 413, "BODY_TOO_LARGE");
    }
    chunks.push(chunk);
  }
  return {
    httpMethod: String(req.method || "GET").toUpperCase(),
    path: url.pathname,
    headers: req.headers,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    body: Buffer.concat(chunks).toString("utf8"),
    isBase64Encoded: false,
  };
}

function startHttpServer() {
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS_HEADERS);
        res.end("");
        return;
      }

      const url = new URL(
        req.url || "/",
        `http://${req.headers.host || "127.0.0.1"}`,
      );
      const path = routePath(url.pathname);
      if (
        req.method === "GET" &&
        (path === "/" || path === "/health") &&
        !url.searchParams.has("taskId")
      ) {
        res.writeHead(200, CORS_HEADERS);
        res.end(
          JSON.stringify({
            ok: true,
            service: "knowseq-api",
            version: FUNCTION_VERSION,
            routes: [
              "POST /knowledge (parse)",
              "POST /knowledge (grade)",
              "POST /knowledge (solve)",
              "POST /knowledge (diagnose)",
              "POST /knowledge (question)",
              "POST /knowledge (explain)",
              "POST /knowledge (report)",
              "POST /knowledge (ping)",
              "POST /knowledge (workspace)",
              "GET /knowledge?taskId=...",
            ],
          }),
        );
        return;
      }

      const event = await requestToEvent(req);
      const result = await exports.main(event);
      res.writeHead(result.statusCode || 200, {
        ...CORS_HEADERS,
        ...(result.headers || {}),
      });
      res.end(result.body || "");
    } catch (error) {
      console.error("[knowseq-api:http]", error);
      res.writeHead(error.status || 500, CORS_HEADERS);
      res.end(
        JSON.stringify({
          error: error.message || "HTTP server error",
          code: error.code || "INTERNAL_ERROR",
        }),
      );
    }
  });

  const port = Number(process.env.PORT) || 9000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`[knowseq-api] HTTP server listening on ${port}`);
  });
  return server;
}

if (require.main === module) {
  startHttpServer();
}

exports.startHttpServer = startHttpServer;
