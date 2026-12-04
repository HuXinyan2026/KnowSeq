import type { KnowledgeNode } from "@/lib/types";

export function normalizeNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000\-—_·:：,，.。;；!！?？()（）【】\[\]{}"'“”‘’]/g, "");
}

export interface TreeRow {
  node: KnowledgeNode;
  depth: number;
}

export function getChildren(
  nodes: KnowledgeNode[],
  parentId: string | null,
): KnowledgeNode[] {
  return nodes.filter((node) => node.parent_id === parentId);
}

export function flattenTree(nodes: KnowledgeNode[]): TreeRow[] {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, KnowledgeNode[]>();

  for (const node of nodes) {
    const parent =
      node.parent_id && ids.has(node.parent_id) && node.parent_id !== node.id
        ? node.parent_id
        : null;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }

  const rows: TreeRow[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    for (const node of children.get(parentId) ?? []) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      rows.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };

  walk(null, 0);

  // Any node trapped in a cycle is still displayed as a root.
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      visited.add(node.id);
      rows.push({ node, depth: 0 });
    }
  }

  return rows;
}

export function getDescendantIds(
  nodes: KnowledgeNode[],
  rootId: string,
): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;

  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parent_id && ids.has(node.parent_id) && !ids.has(node.id)) {
        ids.add(node.id);
        changed = true;
      }
    }
  }

  return ids;
}

export function removeSubtree(
  nodes: KnowledgeNode[],
  rootId: string,
): KnowledgeNode[] {
  const remove = getDescendantIds(nodes, rootId);
  return nodes.filter((node) => !remove.has(node.id));
}

export function getPath(
  nodes: KnowledgeNode[],
  nodeId: string,
): KnowledgeNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: KnowledgeNode[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(nodeId);

  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    path.unshift(cursor);
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
  }

  return path;
}

export function applyKnowledgeMerge(
  existing: KnowledgeNode[],
  parsed: KnowledgeNode[],
  mergeDuplicateIds: Set<string>,
): KnowledgeNode[] {
  const existingByName = new Map<string, KnowledgeNode>();
  for (const node of existing) {
    const key = normalizeNameKey(node.name);
    if (key && !existingByName.has(key)) existingByName.set(key, node);
  }

  const usedIds = new Set(existing.map((node) => node.id));
  const idMap = new Map<string, string>();
  const additions: KnowledgeNode[] = [];
  const updates = new Map<string, KnowledgeNode>();

  for (const node of parsed) {
    const key = normalizeNameKey(node.name);
    const duplicate = existingByName.get(key);

    if (duplicate && mergeDuplicateIds.has(node.id)) {
      idMap.set(node.id, duplicate.id);
      const current = updates.get(duplicate.id) ?? duplicate;
      const exampleKeys = new Set(
        (current.examples ?? []).map((item) =>
          normalizeNameKey(item.question),
        ),
      );
      const mergedExamples = [...(current.examples ?? [])];
      for (const example of node.examples ?? []) {
        const exampleKey = normalizeNameKey(example.question);
        if (!exampleKeys.has(exampleKey)) {
          exampleKeys.add(exampleKey);
          mergedExamples.push(example);
        }
      }
      const properties = [
        ...new Set([
          ...(current.properties ?? []),
          ...(node.properties ?? []),
        ]),
      ];
      const theorems = [
        ...new Set([
          ...(current.theorems ?? []),
          ...(node.theorems ?? []),
        ]),
      ];
      const formulas = [
        ...new Set([
          ...(current.formulas ?? []),
          ...(node.formulas ?? []),
        ]),
      ];
      updates.set(duplicate.id, {
        ...current,
        note: current.note || node.note,
        definition: current.definition || node.definition,
        properties: properties.length > 0 ? properties : current.properties,
        theorems: theorems.length > 0 ? theorems : current.theorems,
        formulas: formulas.length > 0 ? formulas : current.formulas,
        examples:
          mergedExamples.length > 0 ? mergedExamples : current.examples,
      });
      continue;
    }

    let nextId = node.id;
    if (usedIds.has(nextId)) {
      nextId = `k_${Date.now().toString(36)}_${additions.length}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;
    }
    usedIds.add(nextId);
    idMap.set(node.id, nextId);
    additions.push({
      ...node,
      id: nextId,
      parent_id: node.parent_id,
    });
  }

  for (const node of additions) {
    if (!node.parent_id) continue;
    const mapped = idMap.get(node.parent_id);
    if (mapped && mapped !== node.id) node.parent_id = mapped;
    else if (!mapped) node.parent_id = null;
  }

  const existingWithUpdates = existing.map(
    (node) => updates.get(node.id) ?? node,
  );
  const all = [...existingWithUpdates, ...additions];
  const byId = new Map(all.map((node) => [node.id, node]));
  for (const node of additions) {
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

  return all;
}

export function appendGraphNodes(
  existing: KnowledgeNode[],
  incoming: KnowledgeNode[],
): KnowledgeNode[] {
  const usedIds = new Set(existing.map((node) => node.id));
  const idMap = new Map<string, string>();
  const additions: KnowledgeNode[] = [];

  for (const node of incoming) {
    let nextId = node.id;
    if (!nextId || usedIds.has(nextId)) {
      nextId = `k_${Date.now().toString(36)}_${additions.length}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;
    }
    usedIds.add(nextId);
    idMap.set(node.id, nextId);
    additions.push({ ...node, id: nextId });
  }

  for (const node of additions) {
    if (!node.parent_id) continue;
    const mapped = idMap.get(node.parent_id);
    if (mapped && mapped !== node.id) node.parent_id = mapped;
    else node.parent_id = null;
  }

  const all = [...existing, ...additions];
  const byId = new Map(all.map((node) => [node.id, node]));
  for (const node of additions) {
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

  return all;
}

export function updateNode(
  nodes: KnowledgeNode[],
  nodeId: string,
  patch: Partial<KnowledgeNode>,
): KnowledgeNode[] {
  return nodes.map((node) =>
    node.id === nodeId ? { ...node, ...patch, id: node.id } : node,
  );
}

export function addExamplesToNode(
  nodes: KnowledgeNode[],
  nodeId: string,
  examples: KnowledgeNode["examples"] = [],
): KnowledgeNode[] {
  if (examples.length === 0) return nodes;
  return nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const existingIds = new Set((node.examples ?? []).map((item) => item.id));
    const merged = [
      ...(node.examples ?? []),
      ...examples.filter((item) => !existingIds.has(item.id)),
    ];
    return { ...node, examples: merged };
  });
}

export function findBestNodeMatch(
  nodes: KnowledgeNode[],
  knowledgePoint: string,
): KnowledgeNode | null {
  const key = normalizeNameKey(knowledgePoint);
  if (!key) return null;

  const knowledgeNodes = nodes.filter((node) => node.type !== "example");
  const exact = knowledgeNodes.find(
    (node) => normalizeNameKey(node.name) === key,
  );
  if (exact) return exact;

  const contains = knowledgeNodes.find((node) => {
    const nodeKey = normalizeNameKey(node.name);
    return (
      nodeKey.length >= 2 &&
      (key.includes(nodeKey) || nodeKey.includes(key))
    );
  });
  return contains ?? null;
}
