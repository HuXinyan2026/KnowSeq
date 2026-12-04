import {
  DEFAULT_SETTINGS,
  type ApiSettings,
  type KnowledgeNode,
} from "@/lib/types";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getSettingsFromHeaders(headers: Headers): ApiSettings {
  return {
    apiKey: (headers.get("x-api-key") || "").trim(),
    baseUrl: (
      headers.get("x-base-url") || DEFAULT_SETTINGS.baseUrl
    ).trim(),
    textModel: (
      headers.get("x-text-model") || DEFAULT_SETTINGS.textModel
    ).trim(),
    visionModel: (
      headers.get("x-vision-model") || DEFAULT_SETTINGS.visionModel
    ).trim(),
    proxyUrl: (headers.get("x-proxy-url") || "").trim(),
  };
}

export function assertTextModel(settings: ApiSettings): void {
  if (!settings.apiKey) {
    throw new ApiError(
      "还没有配置 API Key。请点击右上角「设置 API Key」填写后再试。",
      401,
      "NO_API_KEY",
    );
  }
  if (!settings.baseUrl || !/^https?:\/\//i.test(settings.baseUrl)) {
    throw new ApiError(
      "API Base URL 格式不正确，应以 http:// 或 https:// 开头。",
      400,
      "BAD_BASE_URL",
    );
  }
  if (!settings.textModel) {
    throw new ApiError("请配置文本模型名称。", 400, "NO_TEXT_MODEL");
  }
}

export function assertVisionModel(settings: ApiSettings): void {
  assertTextModel(settings);
  if (!settings.visionModel) {
    throw new ApiError(
      "当前操作需要视觉模型。请在设置中填写支持图片输入的多模态模型名称（例如 qwen3-vl-plus、gpt-4o-mini 等）。",
      400,
      "NO_VISION_MODEL",
    );
  }
}

export function errorResponse(error: unknown): Response {
  const apiError =
    error instanceof ApiError
      ? error
      : new ApiError(
          error instanceof Error ? error.message : "服务器处理失败，请稍后重试。",
          500,
        );

  return Response.json(
    {
      error: apiError.message,
      code: apiError.code,
    },
    { status: apiError.status },
  );
}

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function cleanNodes(input: unknown, limit = 400): KnowledgeNode[] {
  if (!Array.isArray(input)) return [];

  const records: { id: string; name: string; parentRaw: string | null }[] = [];
  const seenKeys = new Set<string>();
  const usedRawIds = new Set<string>();

  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = asString(row.name).replace(/\s+/g, " ").trim().slice(0, 80);
    if (!name) continue;

    const rawIdValue = row.id;
    const rawId =
      typeof rawIdValue === "number"
        ? String(rawIdValue)
        : asString(rawIdValue).trim();
    const parentRawValue = row.parent_id ?? row.parentId ?? null;
    const parentRaw =
      typeof parentRawValue === "string" && parentRawValue.trim()
        ? parentRawValue.trim()
        : typeof parentRawValue === "number"
          ? String(parentRawValue)
          : null;
    const dedupeKey = `${nameKey(name)}|${parentRaw ?? "__root__"}`;
    if (seenKeys.has(dedupeKey)) continue;

    let id = rawId || `node-${records.length + 1}`;
    if (usedRawIds.has(id)) {
      id = `${id}-${records.length + 1}`;
    }
    usedRawIds.add(id);
    seenKeys.add(dedupeKey);

    records.push({ id, name, parentRaw });
    if (records.length >= limit) break;
  }

  const byRawId = new Map<string, (typeof records)[number]>();
  for (const record of records) {
    if (!byRawId.has(record.id)) byRawId.set(record.id, record);
  }

  const result: KnowledgeNode[] = [];
  const idMap = new Map<string, string>();

  for (const record of records) {
    const newId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? `k_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`
        : `k_${Math.random().toString(36).slice(2, 14)}`;
    idMap.set(record.id, newId);
    result.push({ id: newId, name: record.name, parent_id: null });
  }

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record.parentRaw) continue;

    const parentRecord = byRawId.get(record.parentRaw);
    if (!parentRecord || parentRecord.id === record.id) continue;

    const parentId = idMap.get(parentRecord.id);
    if (!parentId || parentId === result[index].id) continue;
    result[index].parent_id = parentId;
  }

  // Break any accidental cycles so the UI can never recurse forever.
  const byId = new Map(result.map((node) => [node.id, node]));
  for (const node of result) {
    const seen = new Set<string>([node.id]);
    let cursor = node.parent_id;
    while (cursor) {
      if (seen.has(cursor)) {
        node.parent_id = null;
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parent_id ?? null;
    }
  }

  return result;
}

export function mergeNodeCollections(
  collections: KnowledgeNode[][],
  limit = 400,
): KnowledgeNode[] {
  const canonicalByPath = new Map<string, KnowledgeNode>();
  const parentPathByPath = new Map<string, string | null>();

  const pathInfoCache = new Map<string, { key: string; parentKey: string | null }>();

  for (const collection of collections) {
    const byId = new Map(collection.map((node) => [node.id, node]));

    const pathInfo = (
      node: KnowledgeNode,
    ): { key: string; parentKey: string | null } => {
      const cached = pathInfoCache.get(node.id);
      if (cached) return cached;

      const names: string[] = [];
      const seen = new Set<string>();
      let cursor: KnowledgeNode | undefined = node;
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        names.unshift(nameKey(cursor.name));
        cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
      }

      const key = names.join(" > ");
      const parentKey = names.length > 1 ? names.slice(0, -1).join(" > ") : null;
      const value = { key, parentKey };
      pathInfoCache.set(node.id, value);
      return value;
    };

    for (const node of collection) {
      const info = pathInfo(node);
      if (!info.key) continue;
      if (!canonicalByPath.has(info.key)) {
        canonicalByPath.set(info.key, {
          id: node.id,
          name: node.name,
          parent_id: null,
        });
        parentPathByPath.set(info.key, info.parentKey);
      }
    }
  }

  const merged = [...canonicalByPath.values()].slice(0, limit);
  for (const node of merged) {
    const path = [...canonicalByPath.entries()].find(
      ([, value]) => value.id === node.id,
    )?.[0];
    if (!path) continue;
    const parentKey = parentPathByPath.get(path);
    if (!parentKey) continue;
    const parent = canonicalByPath.get(parentKey);
    if (parent && parent.id !== node.id) node.parent_id = parent.id;
  }

  const byId = new Map(merged.map((node) => [node.id, node]));
  for (const node of merged) {
    const seen = new Set<string>([node.id]);
    let cursor = node.parent_id;
    while (cursor) {
      if (seen.has(cursor)) {
        node.parent_id = null;
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parent_id ?? null;
    }
  }

  return merged;
}
