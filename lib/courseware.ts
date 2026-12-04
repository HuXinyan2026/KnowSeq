import type { KnowledgeNode, NodeType } from "@/lib/types";

export interface CoursewareRecord {
  path: string[];
  name: string;
  type: NodeType;
  note: string;
  definition: string;
  properties: string[];
  theorems: string[];
  formulas: string[];
  exampleQuestion: string;
  exampleAnswer: string;
}

function newId(): string {
  return `cw_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function list(value: unknown, limit = 12): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, limit);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\n|；|;/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, limit);
  }
  return [];
}

function normalizePath(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 6);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\s*>\s*|\s*\/\s*/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 6);
  }
  return [];
}

function flatRowPath(
  row: Record<string, unknown>,
  byId: Map<string, Record<string, unknown>>,
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let parentValue = row.parent_id ?? row.parentId ?? null;

  while (typeof parentValue === "string" && parentValue) {
    if (seen.has(parentValue)) break;
    seen.add(parentValue);
    const parent = byId.get(parentValue);
    if (!parent) break;
    const parentName = text(parent.name);
    if (parentName) names.unshift(parentName);
    parentValue = parent.parent_id ?? parent.parentId ?? null;
  }

  return names;
}

export function parseCoursewareRecords(input: unknown): CoursewareRecord[] {
  if (!Array.isArray(input)) return [];
  const rows = input.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object",
  );
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const id = text(row.id);
    if (id) byId.set(id, row);
  }

  const records: CoursewareRecord[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const name = text(row.name).replace(/\s+/g, " ").slice(0, 100);
    if (!name) continue;

    let path = normalizePath(row.path);
    if (path.length === 0) {
      path = flatRowPath(row, byId);
    }

    const exampleQuestion =
      text(row.example_question) ||
      text(row.exampleQuestion) ||
      text(row.example);
    const exampleAnswer =
      text(row.example_answer) ||
      text(row.exampleAnswer) ||
      text(row.answer);
    const type: NodeType =
      row.type === "example" || exampleQuestion ? "example" : "knowledge";
    if (path.length === 0) {
      path = type === "knowledge" ? [name] : ["未分类"];
    }
    const key = `${path.join(">")}::${name}::${type}`;
    if (seen.has(key)) continue;
    seen.add(key);

    records.push({
      path,
      name,
      type,
      note: text(row.note).slice(0, 800),
      definition: text(row.definition).slice(0, 6000),
      properties: list(row.properties),
      theorems: list(row.theorems ?? row.theorem),
      formulas: list(row.formulas ?? row.formula),
      exampleQuestion: exampleQuestion.slice(0, 6000),
      exampleAnswer: exampleAnswer.slice(0, 6000),
    });

    if (records.length >= 300) break;
  }

  return records;
}

function uniqueAppend(target: string[], values: string[]): string[] {
  const seen = new Set(target.map((item) => item.trim().toLowerCase()));
  const next = [...target];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    next.push(value.trim());
  }
  return next;
}

function mergeRecord(node: KnowledgeNode, record: CoursewareRecord): void {
  if (!node.note && record.note) node.note = record.note;
  if (record.definition) {
    if (!node.definition) {
      node.definition = record.definition;
    } else if (!node.definition.includes(record.definition)) {
      node.definition = `${node.definition}\n\n${record.definition}`;
    }
  }
  node.properties = uniqueAppend(node.properties ?? [], record.properties);
  node.theorems = uniqueAppend(node.theorems ?? [], record.theorems);
  node.formulas = uniqueAppend(node.formulas ?? [], record.formulas);

  if (record.type === "example") {
    const question = record.exampleQuestion || record.name;
    const answer = record.exampleAnswer || "解析见课件原文。";
    const examples = node.examples ?? [];
    const exists = examples.some(
      (item) =>
        item.question.trim().toLowerCase() === question.trim().toLowerCase(),
    );
    if (!exists) {
      node.examples = [
        ...examples,
        {
          id: `${node.id}_example_${examples.length + 1}`,
          question,
          answer,
          source: "courseware",
        },
      ];
    }
  }
}

function sameName(a: string, b: string): boolean {
  return (
    a.trim().toLowerCase().replace(/\s+/g, "") ===
    b.trim().toLowerCase().replace(/\s+/g, "")
  );
}

/**
 * Convert page/text records into a single graph.
 * Path components become knowledge nodes, so a section is never duplicated
 * across scanned pages and chapter nodes are always available.
 */
export function buildCoursewareNodes(
  records: CoursewareRecord[],
): KnowledgeNode[] {
  if (records.length === 0) return [];

  const byKey = new Map<string, KnowledgeNode>();
  const ordered: KnowledgeNode[] = [];

  const ensureNode = (
    key: string,
    name: string,
    parentId: string | null,
    type: NodeType,
  ): KnowledgeNode => {
    const existing = byKey.get(key);
    if (existing) return existing;
    const node: KnowledgeNode = {
      id: newId(),
      name,
      parent_id: parentId,
      type,
      note: "",
      definition: "",
      properties: [],
      theorems: [],
      formulas: [],
      examples: [],
    };
    byKey.set(key, node);
    ordered.push(node);
    return node;
  };

  const ensurePath = (path: string[]): { node: KnowledgeNode; key: string } => {
    let parentId: string | null = null;
    let key = "";
    let node: KnowledgeNode | null = null;

    for (const part of path) {
      key = `${key}>${part}`;
      node = ensureNode(`path:${key}`, part, parentId, "knowledge");
      parentId = node.id;
    }

    return {
      node: node as KnowledgeNode,
      key: `path:${key}`,
    };
  };

  for (const record of records) {
    const path = record.path.length > 0 ? record.path : ["未分类"];
    const last = path[path.length - 1];
    const isSelfKnowledge =
      record.type === "knowledge" && sameName(record.name, last);

    if (isSelfKnowledge) {
      const target = ensurePath(path);
      mergeRecord(target.node, record);
      continue;
    }

    const parent = ensurePath(path);
    const key = `node:${path.join(">")}::${record.name}::${record.type}`;
    const node = ensureNode(key, record.name, parent.node.id, record.type);
    mergeRecord(node, record);
  }

  for (const node of ordered) {
    if (!node.note) delete node.note;
    if (!node.definition) delete node.definition;
    if (node.properties?.length === 0) delete node.properties;
    if (node.theorems?.length === 0) delete node.theorems;
    if (node.formulas?.length === 0) delete node.formulas;
    if (node.examples?.length === 0) delete node.examples;
  }

  return ordered.slice(0, 320);
}
