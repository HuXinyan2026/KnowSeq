"use client";

import { useMemo, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/client-utils";
import type { KnowledgeNode } from "@/lib/types";

const CX = 500;
const CY = 380;
const RADII = [0, 162, 292, 404, 494, 566, 620];
const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 760;

interface LayoutNode {
  id: string;
  name: string;
  depth: number;
  x: number;
  y: number;
  angle: number;
  radius: number;
  children: LayoutNode[];
  node: KnowledgeNode | null;
}

function buildLayout(nodes: KnowledgeNode[]): LayoutNode | null {
  if (nodes.length === 0) return null;

  const ids = new Set(nodes.map((node) => node.id));
  const childrenByParent = new Map<string | null, KnowledgeNode[]>();

  for (const node of nodes) {
    const parent =
      node.parent_id && ids.has(node.parent_id) && node.parent_id !== node.id
        ? node.parent_id
        : null;
    const list = childrenByParent.get(parent) ?? [];
    list.push(node);
    childrenByParent.set(parent, list);
  }

  const visited = new Set<string>();

  const rawChildren = (parentId: string | null): KnowledgeNode[] =>
    childrenByParent.get(parentId) ?? [];

  const countLeaves = (node: KnowledgeNode, trail = new Set<string>()): number => {
    if (trail.has(node.id)) return 1;
    const nextTrail = new Set(trail);
    nextTrail.add(node.id);
    const children = rawChildren(node.id).filter(
      (child) => !nextTrail.has(child.id),
    );
    if (children.length === 0) return 1;
    return children.reduce(
      (sum, child) => sum + countLeaves(child, nextTrail),
      0,
    );
  };

  const root: LayoutNode = {
    id: "__root__",
    name: "我的知识树",
    depth: 0,
    x: CX,
    y: CY,
    angle: 0,
    radius: 0,
    children: [],
    node: null,
  };

  const makeNode = (
    node: KnowledgeNode,
    depth: number,
    angle: number,
  ): LayoutNode => {
    visited.add(node.id);
    const radius = RADII[Math.min(depth, RADII.length - 1)];
    return {
      id: node.id,
      name: node.name,
      depth,
      x: CX + Math.cos(angle) * radius,
      y: CY + Math.sin(angle) * radius,
      angle,
      radius,
      children: [],
      node,
    };
  };

  const place = (
    node: KnowledgeNode,
    depth: number,
    start: number,
    end: number,
  ): LayoutNode => {
    const angle = (start + end) / 2;
    const layout = makeNode(node, depth, angle);
    const children = rawChildren(node.id).filter(
      (child) => !visited.has(child.id),
    );

    if (children.length > 0) {
      const weighted = children.map((child) => ({
        child,
        leaves: countLeaves(child),
      }));
      const total = weighted.reduce((sum, item) => sum + item.leaves, 0);
      const gap = children.length > 1 ? 0.03 : 0;
      let cursor = start;
      for (const item of weighted) {
        const span = ((end - start) * item.leaves) / Math.max(1, total);
        layout.children.push(
          place(
            item.child,
            depth + 1,
            cursor + gap / 2,
            cursor + Math.max(gap, span - gap / 2),
          ),
        );
        cursor += span;
      }
    }

    return layout;
  };

  const topLevel = rawChildren(null).filter((node) => !visited.has(node.id));

  if (topLevel.length === 1) {
    const only = topLevel[0];
    const top = makeNode(only, 1, -Math.PI / 2);
    const children = rawChildren(only.id).filter(
      (child) => !visited.has(child.id),
    );

    if (children.length > 0) {
      const weighted = children.map((child) => ({
        child,
        leaves: countLeaves(child),
      }));
      const total = weighted.reduce((sum, item) => sum + item.leaves, 0);
      const start = Math.PI * 0.04;
      const end = Math.PI * 0.96;
      const gap = children.length > 1 ? 0.035 : 0;
      let cursor = start;
      for (const item of weighted) {
        const span = ((end - start) * item.leaves) / Math.max(1, total);
        top.children.push(
          place(
            item.child,
            2,
            cursor + gap / 2,
            cursor + Math.max(gap, span - gap / 2),
          ),
        );
        cursor += span;
      }
    }

    root.children.push(top);
  } else if (topLevel.length > 1) {
    const weighted = topLevel.map((node) => ({
      node,
      leaves: countLeaves(node),
    }));
    const total = weighted.reduce((sum, item) => sum + item.leaves, 0);
    const gap = 0.055;
    let cursor = -Math.PI / 2;

    for (const item of weighted) {
      const span = (Math.PI * 2 * item.leaves) / Math.max(1, total);
      root.children.push(
        place(
          item.node,
          1,
          cursor + gap / 2,
          cursor + Math.max(gap, span - gap / 2),
        ),
      );
      cursor += span;
    }
  }

  // Any remaining cyclic/unreachable nodes are still rendered as chapters.
  let extraIndex = 0;
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const angle = Math.PI / 2 + extraIndex * 0.42;
    root.children.push(
      place(node, 1, angle - 0.08, angle + 0.08),
    );
    extraIndex += 1;
  }

  return root;
}

function edgePath(parent: LayoutNode, child: LayoutNode): string {
  const midRadius = (parent.radius + child.radius) / 2;
  const controlX = CX + Math.cos(child.angle) * midRadius;
  const controlY = CY + Math.sin(child.angle) * midRadius;
  return `M ${parent.x} ${parent.y} Q ${controlX} ${controlY} ${child.x} ${child.y}`;
}

export function MindMap({
  nodes,
  selectedId,
  onSelect,
}: {
  nodes: KnowledgeNode[];
  selectedId: string | null;
  onSelect: (node: KnowledgeNode) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const root = useMemo(() => buildLayout(nodes), [nodes]);

  const edges = useMemo(() => {
    const list: { parent: LayoutNode; child: LayoutNode }[] = [];
    const walk = (node: LayoutNode) => {
      for (const child of node.children) {
        list.push({ parent: node, child });
        walk(child);
      }
    };
    if (root) walk(root);
    return list;
  }, [root]);

  if (!root) return null;

  const clampZoom = (value: number) =>
    Math.min(1.45, Math.max(0.58, Math.round(value * 100) / 100));

  const allNodes = [...edges.map((edge) => edge.child), root];

  return (
    <div className="relative h-full min-h-[520px] w-full overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_center,#ffffff_0%,#F9FAFB_100%)]">
      <div className="dot-paper pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(circle_at_center,black,transparent_75%)]" />

      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-xl border border-gray-200 bg-white/90 p-1 shadow-sm backdrop-blur">
        <button
          type="button"
          onClick={() => setZoom((value) => clampZoom(value - 0.12))}
          className="icon-btn h-7 w-7"
          aria-label="缩小"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-9 text-center font-mono text-[10px] font-semibold text-gray-500">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((value) => clampZoom(value + 0.12))}
          className="icon-btn h-7 w-7"
          aria-label="放大"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          className="icon-btn h-7 w-7"
          aria-label="恢复默认缩放"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        className="relative h-full w-full"
        role="img"
        aria-label="知识树思维导图"
      >
        <defs>
          <linearGradient id="root-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#0F766E" />
          </linearGradient>
          <filter id="node-shadow" x="-20%" y="-30%" width="140%" height="160%">
            <feDropShadow
              dx="0"
              dy="4"
              stdDeviation="5"
              floodColor="#111827"
              floodOpacity="0.09"
            />
          </filter>
        </defs>

        <g
          transform={`translate(${CX} ${CY}) scale(${zoom}) translate(${-CX} ${-CY})`}
        >
          {edges.map(({ parent, child }) => {
            const active =
              selectedId === child.id ||
              (child.node && parent.id === selectedId);
            return (
              <path
                key={`${parent.id}-${child.id}`}
                d={edgePath(parent, child)}
                fill="none"
                stroke={active ? "#34D399" : "#DDE3E8"}
                strokeWidth={active ? 2.1 : 1.35}
                strokeLinecap="round"
                className="transition-all duration-300"
              />
            );
          })}

          {allNodes.map((layout) => {
            const isRoot = layout.depth === 0;
            const selected = selectedId === layout.id;
            const width = isRoot ? 168 : layout.depth === 1 ? 142 : 128;
            const height = isRoot ? 50 : 40;

            if (isRoot) {
              return (
                <g
                  key="root"
                  transform={`translate(${layout.x - width / 2} ${
                    layout.y - height / 2
                  })`}
                  filter="url(#node-shadow)"
                >
                  <rect
                    width={width}
                    height={height}
                    rx={16}
                    fill="url(#root-gradient)"
                  />
                  <text
                    x={width / 2}
                    y={height / 2 + 1}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#ffffff"
                    fontSize="15"
                    fontWeight="700"
                    letterSpacing="0.5"
                  >
                    我的知识树
                  </text>
                </g>
              );
            }

            if (!layout.node) return null;

            return (
              <g
                key={layout.id}
                transform={`translate(${layout.x - width / 2} ${
                  layout.y - height / 2
                })`}
                className="cursor-pointer"
                onClick={() => onSelect(layout.node as KnowledgeNode)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(layout.node as KnowledgeNode);
                  }
                }}
                aria-label={`查看知识点 ${layout.name}`}
              >
                <rect
                  width={width}
                  height={height}
                  rx={12}
                  fill={selected ? "#ECFDF5" : "#FFFFFF"}
                  stroke={selected ? "#34D399" : "#E5E7EB"}
                  strokeWidth={selected ? 2 : 1}
                  filter={selected ? "url(#node-shadow)" : undefined}
                />
                {layout.depth === 1 && (
                  <rect
                    x={0}
                    y={10}
                    width={3}
                    height={height - 20}
                    rx={1.5}
                    fill={selected ? "#10B981" : "#A7F3D0"}
                  />
                )}
                <foreignObject
                  x={8}
                  y={2}
                  width={width - 16}
                  height={height - 4}
                >
                  <div
                    className={cn(
                      "flex h-full items-center justify-center px-1 text-center text-[12px] font-semibold leading-tight",
                      selected ? "text-brand-800" : "text-gray-700",
                    )}
                    style={{
                      display: "flex",
                      height: "100%",
                      overflow: "hidden",
                      wordBreak: "break-all",
                    }}
                  >
                    <span
                      style={{
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {layout.name}
                    </span>
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-xl border border-gray-100 bg-white/85 px-2.5 py-1.5 text-[9px] text-gray-500 shadow-sm backdrop-blur">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-md bg-gradient-to-br from-brand-500 to-teal-700" />
          根节点
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-md border border-gray-200 bg-white" />
          章节
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-md border border-brand-300 bg-brand-50" />
          选中
        </span>
      </div>
    </div>
  );
}
