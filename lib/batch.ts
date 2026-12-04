import type {
  KnowledgeNode,
  NodeType,
  StructureType,
} from "@/lib/types";

export interface BatchNodeRecord {
  level: number;
  type: StructureType;
  name: string;
  parentName: string | null;
  nodeKind: NodeType;
  note: string;
  definition: string;
  properties: string[];
  theorems: string[];
  formulas: string[];
  exampleQuestion: string;
  exampleAnswer: string;
}

function newId(): string {
  return `bt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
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

function structureType(value: unknown, level: number): StructureType {
  if (value === "chapter" || value === "section" || value === "point") {
    return value;
  }
  if (level <= 1) return "chapter";
  if (level === 2) return "section";
  return "point";
}

function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

function mergeString(previous: string, next: string): string {
  if (!next) return previous;
  if (!previous) return next;
  if (previous.includes(next)) return previous;
  return `${previous}\n\n${next}`;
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

function mergeBatchRecords(
  target: BatchNodeRecord,
  source: BatchNodeRecord,
): void {
  target.note = mergeString(target.note, source.note);
  target.definition = mergeString(target.definition, source.definition);
  target.properties = uniqueAppend(target.properties, source.properties);
  target.theorems = uniqueAppend(target.theorems, source.theorems);
  target.formulas = uniqueAppend(target.formulas, source.formulas);
  if (!target.exampleQuestion && source.exampleQuestion) {
    target.exampleQuestion = source.exampleQuestion;
  }
  if (!target.exampleAnswer && source.exampleAnswer) {
    target.exampleAnswer = source.exampleAnswer;
  }
}

export function parseBatchRecords(input: unknown): BatchNodeRecord[] {
  if (!Array.isArray(input)) return [];
  const records: BatchNodeRecord[] = [];
  const byKey = new Map<string, BatchNodeRecord>();

  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = text(row.name).replace(/\s+/g, " ").slice(0, 100);
    if (!name) continue;

    const parsedLevel = Number(row.level);
    const level = Number.isFinite(parsedLevel)
      ? Math.max(1, Math.min(4, Math.round(parsedLevel)))
      : 1;
    const type = structureType(row.type, level);
    const nodeKind: NodeType =
      row.node_kind === "example" || row.nodeKind === "example"
        ? "example"
        : "knowledge";
    const parentNameRaw = row.parent_name ?? row.parentName ?? null;
    const parentName =
      typeof parentNameRaw === "string" && parentNameRaw.trim()
        ? parentNameRaw.trim()
        : null;
    const exampleQuestion =
      text(row.example_question) || text(row.exampleQuestion);
    const exampleAnswer =
      text(row.example_answer) || text(row.exampleAnswer);
    const key = `${level}:${nameKey(name)}`;
    const record: BatchNodeRecord = {
      level,
      type,
      name,
      parentName:
        parentName && nameKey(parentName) === nameKey(name)
          ? null
          : parentName,
      nodeKind:
        exampleQuestion || nodeKind === "example" ? "example" : "knowledge",
      note: text(row.note).slice(0, 1000),
      definition: text(row.definition).slice(0, 6000),
      properties: list(row.properties),
      theorems: list(row.theorems ?? row.theorem),
      formulas: list(row.formulas ?? row.formula),
      exampleQuestion: exampleQuestion.slice(0, 6000),
      exampleAnswer: exampleAnswer.slice(0, 6000),
    };

    const existing = byKey.get(key);
    if (existing) {
      mergeBatchRecords(existing, record);
    } else {
      byKey.set(key, record);
      records.push(record);
    }
    if (records.length >= 220) break;
  }

  return records;
}

export function mergeBatchRecordSets(
  current: BatchNodeRecord[],
  incoming: BatchNodeRecord[],
): BatchNodeRecord[] {
  const byKey = new Map(
    current.map((record) => [`${record.level}:${nameKey(record.name)}`, record]),
  );
  const result = [...current];
  for (const record of incoming) {
    const key = `${record.level}:${nameKey(record.name)}`;
    const existing = byKey.get(key);
    if (existing) {
      mergeBatchRecords(existing, record);
    } else {
      byKey.set(key, record);
      result.push(record);
    }
  }
  return result;
}

function levelsOf(nodes: KnowledgeNode[]): Map<string, number> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const levels = new Map<string, number>();
  const visit = (node: KnowledgeNode, seen: Set<string>): number => {
    if (levels.has(node.id)) return levels.get(node.id) as number;
    if (seen.has(node.id)) return 1;
    const nextSeen = new Set(seen);
    nextSeen.add(node.id);
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    const level = parent ? visit(parent, nextSeen) + 1 : 1;
    levels.set(node.id, level);
    return level;
  };
  for (const node of nodes) visit(node, new Set());
  return levels;
}

function mergeDetail(node: KnowledgeNode, record: BatchNodeRecord): void {
  node.note = mergeString(node.note ?? "", record.note);
  node.definition = mergeString(node.definition ?? "", record.definition);
  node.properties = uniqueAppend(node.properties ?? [], record.properties);
  node.theorems = uniqueAppend(node.theorems ?? [], record.theorems);
  node.formulas = uniqueAppend(node.formulas ?? [], record.formulas);
  if (!node.structureType) node.structureType = record.type;
  if (!node.level) node.level = record.level;

  if (record.nodeKind === "example") {
    const examples = node.examples ?? [];
    const question = record.exampleQuestion || record.name;
    if (!examples.some((item) => nameKey(item.question) === nameKey(question))) {
      node.examples = [
        ...examples,
        {
          id: `${node.id}_ex_${examples.length + 1}`,
          question,
          answer: record.exampleAnswer || "解析见课件原文。",
          source: "courseware",
        },
      ];
    }
  }
  if (!node.note) delete node.note;
  if (!node.definition) delete node.definition;
  if (node.properties?.length === 0) delete node.properties;
  if (node.theorems?.length === 0) delete node.theorems;
  if (node.formulas?.length === 0) delete node.formulas;
  if (node.examples?.length === 0) delete node.examples;
}

export interface BatchMergeResult {
  nodes: KnowledgeNode[];
  added: number;
  matched: number;
  batchCount: number;
}

/**
 * Backend merge used by /api/courseware.
 * - exact same `name + level` -> merge details into existing node (no duplicate)
 * - new node with a resolvable parent -> append below that parent
 * - no parent -> append as a new level-1 node
 * Children of a matched node are attached to the existing node, so a second
 * batch never overwrites or duplicates the existing tree.
 */
export function mergeBatchIntoTree(
  existing: KnowledgeNode[],
  records: BatchNodeRecord[],
): BatchMergeResult {
  const nodes: KnowledgeNode[] = existing.map((node) => ({
    ...node,
    properties: [...(node.properties ?? [])],
    theorems: [...(node.theorems ?? [])],
    formulas: [...(node.formulas ?? [])],
    examples: [...(node.examples ?? [])],
  }));

  const levels = levelsOf(existing);
  const existingByKey = new Map<string, KnowledgeNode>();
  for (const node of nodes) {
    const level = levels.get(node.id) ?? node.level ?? 1;
    if (!node.level) node.level = level;
    existingByKey.set(`${level}:${nameKey(node.name)}`, node);
  }

  const mapped = new Map<string, KnowledgeNode>();
  const batchKeys = records.map(
    (record) => `${record.level}:${nameKey(record.name)}`,
  );

  // First pass: exact name + level matches are merged into existing nodes.
  let matched = 0;
  records.forEach((record, index) => {
    const key = batchKeys[index];
    const existingNode = existingByKey.get(key);
    if (existingNode) {
      mergeDetail(existingNode, record);
      mapped.set(key, existingNode);
      matched += 1;
    }
  });

  // Second pass: new nodes get a stable placeholder id before parents resolve.
  const newNodes: KnowledgeNode[] = [];
  records.forEach((record, index) => {
    const key = batchKeys[index];
    if (mapped.has(key)) return;
    const node: KnowledgeNode = {
      id: newId(),
      name: record.name,
      parent_id: null,
      type: record.nodeKind,
      structureType: record.type,
      level: record.level,
      note: record.note || undefined,
      definition: record.definition || undefined,
      properties: record.properties.length ? record.properties : undefined,
      theorems: record.theorems.length ? record.theorems : undefined,
      formulas: record.formulas.length ? record.formulas : undefined,
    };
    if (record.nodeKind === "example") {
      node.examples = [
        {
          id: `${node.id}_ex`,
          question: record.exampleQuestion || record.name,
          answer: record.exampleAnswer || "解析见课件原文。",
          source: "courseware",
        },
      ];
    }
    newNodes.push(node);
    mapped.set(key, node);
    nodes.push(node);
  });

  // Third pass: resolve parent_name to existing or newly created batch nodes.
  for (const record of records) {
    const key = `${record.level}:${nameKey(record.name)}`;
    const node = mapped.get(key);
    if (!node || existingByKey.has(key)) continue;
    if (!record.parentName) {
      // No parent: append as a new level-1 node.
      node.parent_id = null;
      node.level = 1;
      continue;
    }

    const parentKey = `${Math.max(1, record.level - 1)}:${nameKey(
      record.parentName,
    )}`;
    const parent = mapped.get(parentKey) ?? existingByKey.get(parentKey);
    node.parent_id = parent?.id ?? null;
    if (!parent) {
      // parent_name could not be resolved: fall back to a new level-1 node.
      node.level = 1;
    } else {
      node.level =
        (levels.get(parent.id) ?? parent.level ?? record.level - 1) + 1;
    }
  }

  return {
    nodes,
    added: newNodes.length,
    matched,
    batchCount: records.length,
  };
}
