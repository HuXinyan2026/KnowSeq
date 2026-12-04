"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import dagre from "dagre";
import {
  BookOpen,
  Lightbulb,
  Minus,
  Plus,
  StickyNote,
} from "lucide-react";
import { cn } from "@/lib/client-utils";
import type { KnowledgeNode } from "@/lib/types";

const NODE_WIDTH = 238;
const NODE_HEIGHT = 62;

type TreeNodeData = {
  node: KnowledgeNode;
  hasChildren: boolean;
  expanded: boolean;
  selected: boolean;
  childCount: number;
  onToggle: (id: string) => void;
  onSelect: (node: KnowledgeNode) => void;
} & Record<string, unknown>;

type TreeFlowNode = Node<TreeNodeData, "treeNode">;

function TreeNode({ data }: NodeProps<TreeFlowNode>) {
  const isExample = data.node.type === "example";
  const [tooltip, setTooltip] = useState<{ x: number; y: number } | null>(
    null,
  );
  return (
    <div
      className="relative"
      style={{ width: NODE_WIDTH }}
      onMouseEnter={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setTooltip({
          x: Math.min(
            Math.max(rect.left + rect.width / 2, 158),
            window.innerWidth - 158,
          ),
          y: rect.bottom + 8,
        });
      }}
      onMouseLeave={() => setTooltip(null)}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-1 !w-1 !border-0 !bg-transparent"
      />
      <div
        onClick={() => data.onSelect(data.node)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            data.onSelect(data.node);
          }
        }}
        className={cn(
          "relative flex h-[62px] w-full cursor-pointer items-center gap-2.5 rounded-[14px] border bg-white px-3 shadow-[0_3px_14px_rgba(17,24,39,0.06)] transition-all duration-200",
          isExample
            ? "border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-white hover:border-amber-300"
            : "border-gray-200/90 hover:border-brand-300",
          data.selected &&
            (isExample
              ? "border-amber-400 shadow-[0_0_0_2px_rgba(251,191,36,0.2),0_10px_28px_rgba(245,158,11,0.16)]"
              : "border-brand-400 shadow-[0_0_0_2px_rgba(16,185,129,0.16),0_12px_30px_rgba(16,185,129,0.16)]"),
        )}
      >
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]",
            isExample
              ? "bg-amber-100 text-amber-600"
              : "bg-brand-50 text-brand-600",
          )}
        >
          {isExample ? (
            <Lightbulb className="h-4 w-4" />
          ) : (
            <BookOpen className="h-4 w-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block overflow-hidden text-[12px] font-semibold leading-[1.35] text-gray-800",
              "[-webkit-box-orient:vertical] [-webkit-line-clamp:2] [display:-webkit-box]",
            )}
          >
            {data.node.name}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            {isExample ? (
              <span className="rounded bg-amber-100 px-1 py-[1px] text-[8px] font-semibold text-amber-700">
                例题
              </span>
            ) : (
              <span className="text-[8px] text-gray-400">
                {data.childCount > 0
                  ? `${data.childCount} 个下级`
                  : "知识点"}
              </span>
            )}
            {data.node.note && (
              <StickyNote className="h-2.5 w-2.5 text-gray-300" />
            )}
          </span>
        </span>

        {data.hasChildren && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              data.onToggle(data.node.id);
            }}
            className={cn(
              "absolute -right-3 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-white shadow-md transition hover:scale-110",
              data.expanded
                ? "bg-gray-700 hover:bg-gray-900"
                : "bg-brand-600 hover:bg-brand-700",
            )}
            aria-label={data.expanded ? "收起子节点" : "展开子节点"}
            title={data.expanded ? "收起" : "展开"}
          >
            {data.expanded ? (
              <Minus className="h-3 w-3" />
            ) : (
              <Plus className="h-3 w-3" />
            )}
          </button>
        )}
        <Handle
          type="source"
          position={Position.Right}
          className="!h-1 !w-1 !border-0 !bg-transparent"
        />
      </div>

      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{
              position: "fixed",
              left: tooltip.x,
              top: tooltip.y,
              transform: "translateX(-50%)",
              zIndex: 95,
            }}
            className="pointer-events-none w-[286px] rounded-xl border border-gray-200/80 bg-white p-3 shadow-[0_18px_45px_-15px_rgba(17,24,39,0.35)]"
          >
            <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
              <StickyNote className="h-3 w-3 text-brand-500" />
              备注
            </div>
            <p className="mt-1.5 line-clamp-4 text-[11px] leading-relaxed text-gray-600">
              {data.node.note || "暂无备注。点击节点后可在右侧添加。"}
            </p>
            {data.node.examples && data.node.examples.length > 0 && (
              <p className="mt-2 border-t border-gray-100 pt-1.5 text-[9px] text-amber-600">
                含 {data.node.examples.length} 道例题
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

const nodeTypes = {
  treeNode: TreeNode,
} satisfies NodeTypes;

interface VisibleGraph {
  nodes: KnowledgeNode[];
  edges: { source: string; target: string }[];
  childCount: Map<string, number>;
}

function buildVisibleGraph(
  nodes: KnowledgeNode[],
  expanded: Set<string>,
): VisibleGraph {
  const ids = new Set(nodes.map((node) => node.id));
  const byParent = new Map<string | null, KnowledgeNode[]>();
  for (const node of nodes) {
    const parent =
      node.parent_id && ids.has(node.parent_id) && node.parent_id !== node.id
        ? node.parent_id
        : null;
    const list = byParent.get(parent) ?? [];
    list.push(node);
    byParent.set(parent, list);
  }

  const visible: KnowledgeNode[] = [];
  const edges: { source: string; target: string }[] = [];
  const childCount = new Map<string, number>();
  const visited = new Set<string>();
  const reachable = new Set<string>();

  const markReachable = (parentId: string | null) => {
    for (const node of byParent.get(parentId) ?? []) {
      if (reachable.has(node.id)) continue;
      reachable.add(node.id);
      markReachable(node.id);
    }
  };
  markReachable(null);

  const walk = (parentId: string | null) => {
    for (const node of byParent.get(parentId) ?? []) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      visible.push(node);
      const children = byParent.get(node.id) ?? [];
      childCount.set(node.id, children.length);
      if (parentId && expanded.has(parentId)) {
        edges.push({ source: parentId, target: node.id });
      }
      if (expanded.has(node.id)) walk(node.id);
    }
  };

  walk(null);

  // Only cycles / malformed nodes are unreachable; hidden children are intentional.
  for (const node of nodes) {
    if (reachable.has(node.id)) continue;
    visited.add(node.id);
    visible.push(node);
    childCount.set(node.id, byParent.get(node.id)?.length ?? 0);
  }

  return { nodes: visible, edges, childCount };
}

function layoutGraph(
  visible: VisibleGraph,
  selectedId: string | null,
  onToggle: (id: string) => void,
  onSelect: (node: KnowledgeNode) => void,
  expanded: Set<string>,
): { nodes: TreeFlowNode[]; edges: Edge[] } {
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: "LR",
    nodesep: 18,
    ranksep: 86,
    marginx: 28,
    marginy: 28,
  });

  for (const node of visible.nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of visible.edges) {
    graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);

  const nodes: TreeFlowNode[] = visible.nodes.map((node) => {
    const position = graph.node(node.id) as
      | { x: number; y: number }
      | undefined;
    return {
      id: node.id,
      type: "treeNode",
      position: {
        x: (position?.x ?? 0) - NODE_WIDTH / 2,
        y: (position?.y ?? 0) - NODE_HEIGHT / 2,
      },
      data: {
        node,
        hasChildren: (visible.childCount.get(node.id) ?? 0) > 0,
        expanded: expanded.has(node.id),
        selected: node.id === selectedId,
        childCount: visible.childCount.get(node.id) ?? 0,
        onToggle,
        onSelect,
      },
      draggable: false,
      zIndex: node.id === selectedId ? 100 : 1,
    };
  });

  const edges: Edge[] = visible.edges.map((edge) => ({
    id: `${edge.source}-${edge.target}`,
    source: edge.source,
    target: edge.target,
    type: "smoothstep",
    style: {
      stroke:
        edge.target === selectedId ||
        (edge.source === selectedId && expanded.has(selectedId))
          ? "#34D399"
          : "#DDE3E8",
      strokeWidth:
        edge.target === selectedId ||
        (edge.source === selectedId && expanded.has(selectedId))
          ? 2
          : 1.35,
    },
  }));

  return { nodes, edges };
}

function GraphTreeCanvas({
  nodes,
  selectedId,
  graphId,
  onSelect,
  heightClass = "h-full",
  expandDepth,
}: {
  nodes: KnowledgeNode[];
  selectedId: string | null;
  graphId: string;
  onSelect: (node: KnowledgeNode) => void;
  heightClass?: string;
  expandDepth?: number;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const { fitView } = useReactFlow();
  const nodesKey = useMemo(() => nodes.map((node) => node.id).join(","), [nodes]);

  useEffect(() => {
    if (!expandDepth || expandDepth <= 0) {
      setExpanded(new Set());
      return;
    }
    const ids = new Set(nodes.map((node) => node.id));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const depthOf = (node: KnowledgeNode) => {
      let depth = 0;
      let cursor = node;
      const seen = new Set<string>();
      while (cursor.parent_id && ids.has(cursor.parent_id) && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        depth += 1;
        const parent = byId.get(cursor.parent_id);
        if (!parent) break;
        cursor = parent;
      }
      return depth;
    };
    const next = new Set<string>();
    for (const node of nodes) {
      if (depthOf(node) < expandDepth) next.add(node.id);
    }
    setExpanded(next);
  }, [graphId, nodesKey, expandDepth]);

  const visible = useMemo(
    () => buildVisibleGraph(nodes, expanded),
    [nodes, expanded],
  );

  const toggle = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const layout = useMemo(
    () => layoutGraph(visible, selectedId, toggle, onSelect, expanded),
    [visible, selectedId, expanded, onSelect],
  );

  const layoutKey = useMemo(
    () =>
      `${graphId}:${[...expanded].sort().join(",")}:${visible.nodes
        .map((node) => node.id)
        .join(",")}`,
    [graphId, expanded, visible.nodes],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.18, duration: 260, maxZoom: 1.15 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [layoutKey, fitView]);

  if (nodes.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_center,#ffffff,#F9FAFB)]">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-500 shadow-card">
          <BookOpen className="h-6 w-6" />
        </div>
        <p className="text-sm font-semibold text-gray-700">图谱还是空的</p>
        <p className="max-w-xs text-center text-[11px] leading-relaxed text-gray-400">
          去工作台或课件录入页面导入资料，生成第一棵知识树。
        </p>
      </div>
    );
  }

  return (
    <div className={cn("relative w-full overflow-hidden", heightClass)}>
      <ReactFlow
        nodes={layout.nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }}
        minZoom={0.35}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        panOnScroll
        zoomOnScroll
        proOptions={{ hideAttribution: true }}
        className="[&_.react-flow__controls]:overflow-hidden [&_.react-flow__controls]:rounded-xl [&_.react-flow__controls]:border [&_.react-flow__controls]:border-gray-200 [&_.react-flow__controls]:shadow-sm"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.2}
          color="#DDE5E1"
        />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
      <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2 rounded-xl border border-gray-100 bg-white/90 px-2.5 py-1.5 text-[9px] text-gray-500 shadow-sm backdrop-blur">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-md border border-brand-200 bg-brand-50" />
          知识点
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-md border border-amber-300 bg-amber-100" />
          例题
        </span>
        <span className="ml-1 text-gray-300">·</span>
        <span>点击 + 展开</span>
      </div>
    </div>
  );
}

export function GraphTree(props: {
  nodes: KnowledgeNode[];
  selectedId: string | null;
  graphId: string;
  onSelect: (node: KnowledgeNode) => void;
  heightClass?: string;
  expandDepth?: number;
}) {
  return (
    <ReactFlowProvider>
      <GraphTreeCanvas {...props} />
    </ReactFlowProvider>
  );
}
