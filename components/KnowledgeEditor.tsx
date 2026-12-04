"use client";

import { useState } from "react";
import {
  Check,
  FileText,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { cn, uid } from "@/lib/client-utils";
import { flattenTree, getChildren, removeSubtree } from "@/lib/tree";
import type { KnowledgeNode } from "@/lib/types";

export function KnowledgeEditor({
  nodes,
  onChange,
  duplicateIds,
}: {
  nodes: KnowledgeNode[];
  onChange: (nodes: KnowledgeNode[]) => void;
  duplicateIds: Set<string>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const rows = flattenTree(nodes);

  const startEdit = (node: KnowledgeNode) => {
    setEditingId(node.id);
    setDraft(node.name);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const name = draft.replace(/\s+/g, " ").trim().slice(0, 80);
    if (name) {
      onChange(
        nodes.map((node) => (node.id === editingId ? { ...node, name } : node)),
      );
    }
    setEditingId(null);
    setDraft("");
  };

  const addNode = (parentId: string | null) => {
    const id = uid("k");
    const newNode: KnowledgeNode = {
      id,
      name: parentId ? "新知识点" : "新章节",
      parent_id: parentId,
    };
    onChange([...nodes, newNode]);
    setEditingId(id);
    setDraft(newNode.name);
  };

  const deleteNode = (node: KnowledgeNode) => {
    const children = getChildren(nodes, node.id);
    const extra = children.length ? `及其 ${children.length} 个子节点` : "";
    if (!window.confirm(`确定删除「${node.name}」${extra}吗？`)) return;
    onChange(removeSubtree(nodes, node.id));
    if (editingId === node.id) setEditingId(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
        <p className="text-xs text-gray-500">
          <span className="font-semibold text-gray-700">{rows.length}</span>{" "}
          个节点 · 点击铅笔改名，可增删层级
        </p>
        <button
          type="button"
          onClick={() => addNode(null)}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 transition hover:bg-brand-50"
        >
          <Plus className="h-3.5 w-3.5" />
          添加章节
        </button>
      </div>

      <div className="scrollbar-thin min-h-[220px] flex-1 overflow-y-auto p-2.5">
        {rows.length === 0 ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
            <FolderTree className="h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">还没有知识点</p>
            <button
              type="button"
              onClick={() => addNode(null)}
              className="mt-2 text-xs font-semibold text-brand-700 hover:underline"
            >
              手动添加第一个章节
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {rows.map(({ node, depth }) => {
              const isEditing = editingId === node.id;
              const duplicate = duplicateIds.has(node.id);
              const hasChildren = getChildren(nodes, node.id).length > 0;

              return (
                <div
                  key={node.id}
                  className="group relative"
                  style={{ paddingLeft: `${Math.min(depth, 8) * 18}px` }}
                >
                  {depth > 0 && (
                    <span
                      className="pointer-events-none absolute left-[7px] top-1/2 h-px w-2 -translate-y-1/2 bg-gray-200"
                      style={{ left: `${Math.min(depth, 8) * 18 - 11}px` }}
                    />
                  )}
                  <div
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1.5 transition",
                      isEditing
                        ? "border-brand-200 bg-brand-50/60"
                        : "hover:border-gray-200 hover:bg-gray-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                        depth === 0
                          ? "bg-brand-50 text-brand-700"
                          : "bg-gray-100 text-gray-400",
                      )}
                    >
                      {hasChildren || depth === 0 ? (
                        <FolderTree className="h-3.5 w-3.5" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                    </span>

                    {isEditing ? (
                      <>
                        <input
                          autoFocus
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              commitEdit();
                            }
                          }}
                          className="min-w-0 flex-1 rounded-md border border-brand-300 bg-white px-2 py-1 text-[13px] outline-none ring-2 ring-brand-100"
                        />
                        <button
                          type="button"
                          onClick={commitEdit}
                          className="rounded-md p-1 text-brand-700 hover:bg-brand-100"
                          aria-label="保存名称"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-md p-1 text-gray-400 hover:bg-gray-200"
                          aria-label="取消"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onDoubleClick={() => startEdit(node)}
                          onClick={() => startEdit(node)}
                          className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-gray-700 hover:text-gray-900"
                          title={node.name}
                        >
                          {node.name}
                        </button>
                        {duplicate && (
                          <span className="hidden shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 sm:inline">
                            重名
                          </span>
                        )}
                        <div className="flex shrink-0 items-center opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => addNode(node.id)}
                            className="rounded-md p-1 text-gray-400 hover:bg-white hover:text-brand-700"
                            title="添加子知识点"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(node)}
                            className="rounded-md p-1 text-gray-400 hover:bg-white hover:text-gray-700"
                            title="重命名"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteNode(node)}
                            className="rounded-md p-1 text-gray-400 hover:bg-white hover:text-rose-600"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
