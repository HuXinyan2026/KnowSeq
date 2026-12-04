"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Database,
  GraduationCap,
  HardDrive,
  Layers3,
  MoreHorizontal,
  Network,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/client-utils";
import { SUBJECT_COLORS } from "@/lib/demo-data";
import type { KnowledgeGraph, Subject } from "@/lib/types";

function SidebarContent({
  subjects,
  graphs,
  activeSubjectId,
  activeGraphId,
  configured,
  onSelectSubject,
  onSelectGraph,
  onOpenSubjectModal,
  onOpenGraphModal,
  onRenameSubject,
  onDeleteSubject,
  onRenameGraph,
  onDeleteGraph,
  onClose,
  mobile,
}: {
  subjects: Subject[];
  graphs: KnowledgeGraph[];
  activeSubjectId: string;
  activeGraphId: string;
  configured: boolean;
  onSelectSubject: (id: string) => void;
  onSelectGraph: (id: string) => void;
  onOpenSubjectModal: () => void;
  onOpenGraphModal: () => void;
  onRenameSubject: (id: string, name: string, color: string) => void;
  onDeleteSubject: (id: string) => void;
  onRenameGraph: (id: string, name: string) => void;
  onDeleteGraph: (id: string) => void;
  onClose?: () => void;
  mobile?: boolean;
}) {
  const [editSubject, setEditSubject] = useState<{
    id: string;
    name: string;
    color: string;
  } | null>(null);
  const [editGraph, setEditGraph] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const activeSubject = subjects.find(
    (subject) => subject.id === activeSubjectId,
  );
  const subjectGraphs = graphs.filter(
    (graph) => graph.subjectId === activeSubjectId,
  );

  const selectSubject = (id: string) => {
    onSelectSubject(id);
    if (mobile) onClose?.();
  };
  const selectGraph = (id: string) => {
    onSelectGraph(id);
    if (mobile) onClose?.();
  };

  return (
    <>
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-brand-400 via-brand-500 to-teal-600 text-white shadow-lg shadow-brand-950/30">
            <Sparkles className="h-[18px] w-[18px]" />
            <span className="absolute -bottom-2 -right-2 h-5 w-5 rounded-full bg-white/20" />
          </span>
          <div className="leading-tight">
            <p className="text-[15px] font-bold tracking-tight text-white">
              知序
            </p>
            <p className="text-[9px] font-medium tracking-[0.17em] text-white/35">
              AI LEARNING STUDIO
            </p>
          </div>
        </div>
        {mobile && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
            aria-label="关闭侧边栏"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4">
        <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.055] p-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/20">
              <GraduationCap className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white/90">
                本地学习空间
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[10px] text-white/40">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    configured ? "bg-brand-400" : "bg-amber-400",
                  )}
                />
                {configured ? "AI 已连接" : "待配置 API Key"}
              </p>
            </div>
          </div>
        </div>

        <section>
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
              科目
            </p>
            <button
              type="button"
              onClick={onOpenSubjectModal}
              className="flex h-6 w-6 items-center justify-center rounded-lg border border-white/10 text-white/45 transition hover:border-brand-400/40 hover:bg-brand-400/10 hover:text-brand-300"
              aria-label="新建科目"
              title="新建科目"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {subjects.length === 0 ? (
              <p className="px-2 py-2 text-[10px] leading-relaxed text-white/30">
                还没有科目，点击右上角 + 创建。
              </p>
            ) : null}
            {subjects.map((subject) => {
              const count = graphs.filter(
                (graph) => graph.subjectId === subject.id,
              ).length;
              const active = subject.id === activeSubjectId;
              return (
                <div key={subject.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => selectSubject(subject.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 pr-8 text-left transition",
                      active
                        ? "bg-white/[0.09] text-white"
                        : "text-white/55 hover:bg-white/[0.05] hover:text-white/85",
                    )}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white shadow-sm"
                      style={{ backgroundColor: subject.color }}
                    >
                      {subject.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {subject.name}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[9px]",
                        active
                          ? "bg-white/10 text-white/55"
                          : "bg-white/[0.04] text-white/30",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setEditSubject({
                        id: subject.id,
                        name: subject.name,
                        color: subject.color,
                      });
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/40 opacity-100 transition hover:bg-white/10 hover:text-white/80 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                    aria-label="编辑科目"
                    title="重命名 / 删除科目"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mx-1 my-4 h-px bg-white/[0.07]" />

        <section>
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
                图谱
              </p>
              {activeSubject && (
                <p className="mt-0.5 truncate text-[9px] text-white/25">
                  {activeSubject.name}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenGraphModal}
              disabled={!activeSubject}
              className="flex h-6 w-6 items-center justify-center rounded-lg border border-white/10 text-white/45 transition hover:border-brand-400/40 hover:bg-brand-400/10 hover:text-brand-300 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="新建图谱"
              title="新建图谱"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {subjectGraphs.length === 0 ? (
              <button
                type="button"
                onClick={onOpenGraphModal}
                className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/10 px-3 py-5 text-white/35 transition hover:border-brand-400/30 hover:text-brand-300"
              >
                <Layers3 className="h-5 w-5" />
                <span className="text-[10px]">新建第一个图谱</span>
              </button>
            ) : (
              subjectGraphs.map((graph) => {
                const active = graph.id === activeGraphId;
                const knowledgeCount = graph.nodes.filter(
                  (node) => node.type !== "example",
                ).length;
                return (
                  <div key={graph.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => selectGraph(graph.id)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 pr-8 text-left transition",
                        active
                          ? "border border-brand-400/20 bg-brand-400/[0.12] text-brand-100"
                          : "border border-transparent text-white/50 hover:bg-white/[0.05] hover:text-white/80",
                      )}
                    >
                      <Network
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          active ? "text-brand-300" : "text-white/30",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium">
                        {graph.name}
                      </span>
                      <span className="text-[9px] text-white/30">
                        {knowledgeCount}
                      </span>
                      <ChevronRight
                        className={cn(
                          "h-3 w-3 shrink-0 text-white/20 transition group-hover:text-white/40",
                          active && "text-brand-300/60",
                        )}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditGraph({ id: graph.id, name: graph.name });
                      }}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/40 opacity-100 transition hover:bg-white/10 hover:text-white/80 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                      aria-label="编辑图谱"
                      title="重命名 / 删除图谱"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      <div className="shrink-0 border-t border-white/[0.08] p-3">
        <div className="rounded-xl bg-white/[0.04] p-2.5">
          <div className="flex items-center gap-1.5 text-[9px] text-white/35">
            <HardDrive className="h-3 w-3" />
            浏览器本地保存
            <span className="ml-auto flex items-center gap-1 text-brand-400/70">
              <Database className="h-2.5 w-2.5" />
              自动同步
            </span>
          </div>
          <p className="mt-1 text-[9px] leading-relaxed text-white/20">
            切换科目与图谱，无需手动保存
          </p>
        </div>
      </div>

      <Modal
        open={Boolean(editSubject)}
        onClose={() => setEditSubject(null)}
        title="编辑科目"
        description="修改名称和标识色，或删除整个科目及其下所有图谱。"
        className="max-w-md"
      >
        {editSubject ? (
          <div className="space-y-4 px-6 py-5">
            <div>
              <label className="label" htmlFor="edit-subject-name">
                科目名称
              </label>
              <input
                id="edit-subject-name"
                value={editSubject.name}
                onChange={(event) =>
                  setEditSubject({ ...editSubject, name: event.target.value })
                }
                autoFocus
                className="input"
              />
            </div>
            <div>
              <p className="label">科目标识色</p>
              <div className="flex flex-wrap gap-2">
                {SUBJECT_COLORS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      setEditSubject({ ...editSubject, color: item })
                    }
                    className={cn(
                      "h-8 w-8 rounded-full transition",
                      editSubject.color === item
                        ? "ring-2 ring-gray-900 ring-offset-2"
                        : "hover:scale-110",
                    )}
                    style={{ backgroundColor: item }}
                    aria-label={`选择颜色 ${item}`}
                  />
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost text-xs text-rose-600"
                onClick={() => {
                  if (
                    !window.confirm(
                      `确定删除科目「${editSubject.name}」？其下所有图谱也会被删除。`,
                    )
                  ) {
                    return;
                  }
                  onDeleteSubject(editSubject.id);
                  setEditSubject(null);
                }}
              >
                删除科目
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditSubject(null)}
                  className="btn-ghost text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn-primary text-xs"
                  onClick={() => {
                    const clean = editSubject.name.trim();
                    if (!clean) return;
                    onRenameSubject(editSubject.id, clean, editSubject.color);
                    setEditSubject(null);
                  }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(editGraph)}
        onClose={() => setEditGraph(null)}
        title="编辑图谱"
        description="修改图谱名称，或删除整个图谱。"
        className="max-w-md"
      >
        {editGraph ? (
          <div className="space-y-4 px-6 py-5">
            <div>
              <label className="label" htmlFor="edit-graph-name">
                图谱名称
              </label>
              <input
                id="edit-graph-name"
                value={editGraph.name}
                onChange={(event) =>
                  setEditGraph({ ...editGraph, name: event.target.value })
                }
                autoFocus
                className="input"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost text-xs text-rose-600"
                onClick={() => {
                  if (
                    !window.confirm(
                      `确定删除图谱「${editGraph.name}」？其中所有知识点会被删除。`,
                    )
                  ) {
                    return;
                  }
                  onDeleteGraph(editGraph.id);
                  setEditGraph(null);
                }}
              >
                删除图谱
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditGraph(null)}
                  className="btn-ghost text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn-primary text-xs"
                  onClick={() => {
                    const clean = editGraph.name.trim();
                    if (!clean) return;
                    onRenameGraph(editGraph.id, clean);
                    setEditGraph(null);
                  }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}

export function Sidebar({
  subjects,
  graphs,
  activeSubjectId,
  activeGraphId,
  configured,
  mobileOpen,
  onClose,
  onSelectSubject,
  onSelectGraph,
  onCreateSubject,
  onCreateGraph,
  onRenameSubject,
  onDeleteSubject,
  onRenameGraph,
  onDeleteGraph,
}: {
  subjects: Subject[];
  graphs: KnowledgeGraph[];
  activeSubjectId: string;
  activeGraphId: string;
  configured: boolean;
  mobileOpen: boolean;
  onClose: () => void;
  onSelectSubject: (id: string) => void;
  onSelectGraph: (id: string) => void;
  onCreateSubject: (name: string, color: string) => void;
  onCreateGraph: (name: string) => void;
  onRenameSubject: (id: string, name: string, color: string) => void;
  onDeleteSubject: (id: string) => void;
  onRenameGraph: (id: string, name: string) => void;
  onDeleteGraph: (id: string) => void;
}) {
  const [subjectOpen, setSubjectOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState(SUBJECT_COLORS[0]);
  const [error, setError] = useState("");
  const activeSubject = subjects.find(
    (subject) => subject.id === activeSubjectId,
  );

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  const openSubject = () => {
    setName(`科目 ${subjects.length + 1}`);
    setColor(SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]);
    setError("");
    setSubjectOpen(true);
  };
  const openGraph = () => {
    if (!activeSubject) return;
    setName(`${activeSubject.name} 新图谱`);
    setError("");
    setGraphOpen(true);
  };

  const submitSubject = () => {
    const clean = name.trim();
    if (!clean) {
      setError("请填写科目名称。");
      return;
    }
    onCreateSubject(clean, color);
    setSubjectOpen(false);
    if (mobileOpen) onClose();
  };
  const submitGraph = () => {
    const clean = name.trim();
    if (!clean) {
      setError("请填写图谱名称。");
      return;
    }
    onCreateGraph(clean);
    setGraphOpen(false);
    if (mobileOpen) onClose();
  };

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-50 hidden w-[274px] flex-col overflow-hidden border-r border-black/20 bg-[#0B1714] shadow-2xl lg:flex">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgba(16,185,129,0.16),transparent_38%),radial-gradient(circle_at_90%_80%,rgba(59,130,246,0.08),transparent_40%)]" />
        <div className="relative flex h-full flex-col">
          <SidebarContent
            subjects={subjects}
            graphs={graphs}
            activeSubjectId={activeSubjectId}
            activeGraphId={activeGraphId}
            configured={configured}
            onSelectSubject={onSelectSubject}
            onSelectGraph={onSelectGraph}
            onOpenSubjectModal={openSubject}
            onOpenGraphModal={openGraph}
            onRenameSubject={onRenameSubject}
            onDeleteSubject={onDeleteSubject}
            onRenameGraph={onRenameGraph}
            onDeleteGraph={onDeleteGraph}
          />
        </div>
      </aside>

      <div
        className={cn(
          "fixed inset-0 z-[60] lg:hidden",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭侧边栏"
          className={cn(
            "absolute inset-0 bg-gray-950/45 backdrop-blur-sm transition-opacity duration-300",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
        />
        <aside
          className={cn(
            "relative flex h-full w-[286px] flex-col overflow-hidden border-r border-black/20 bg-[#0B1714] shadow-float transition-transform duration-300",
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgba(16,185,129,0.16),transparent_38%)]" />
          <div className="relative flex h-full flex-col">
            <SidebarContent
              subjects={subjects}
              graphs={graphs}
              activeSubjectId={activeSubjectId}
              activeGraphId={activeGraphId}
              configured={configured}
              onSelectSubject={onSelectSubject}
              onSelectGraph={onSelectGraph}
              onOpenSubjectModal={openSubject}
              onOpenGraphModal={openGraph}
              onRenameSubject={onRenameSubject}
              onDeleteSubject={onDeleteSubject}
              onRenameGraph={onRenameGraph}
              onDeleteGraph={onDeleteGraph}
              onClose={onClose}
              mobile
            />
          </div>
        </aside>
      </div>

      <Modal
        open={subjectOpen}
        onClose={() => setSubjectOpen(false)}
        title="新建科目"
        description="科目用于组织同一门课程下的多个知识图谱。"
        className="max-w-md"
      >
        <div className="space-y-4 px-6 py-5">
          <div>
            <label className="label" htmlFor="subject-name">
              科目名称
            </label>
            <input
              id="subject-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitSubject();
              }}
              autoFocus
              className="input"
              placeholder="例如：高等数学"
            />
          </div>
          <div>
            <p className="label">科目标识色</p>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_COLORS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setColor(item)}
                  className={cn(
                    "h-8 w-8 rounded-full transition",
                    color === item
                      ? "ring-2 ring-gray-900 ring-offset-2"
                      : "hover:scale-110",
                  )}
                  style={{ backgroundColor: item }}
                  aria-label={`选择颜色 ${item}`}
                />
              ))}
            </div>
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSubjectOpen(false)}
              className="btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={submitSubject}
              className="btn-primary text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              创建科目
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        title="新建图谱"
        description={`将创建在「${activeSubject?.name ?? "当前科目"}」下。`}
        className="max-w-md"
      >
        <div className="space-y-4 px-6 py-5">
          <div>
            <label className="label" htmlFor="graph-name">
              图谱名称
            </label>
            <input
              id="graph-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitGraph();
              }}
              autoFocus
              className="input"
              placeholder="例如：函数与极限"
            />
          </div>
          <div className="flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50/70 p-3 text-[11px] leading-relaxed text-brand-800">
            <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            新图谱默认为空，可以从工作台、课件录入页面导入内容。
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setGraphOpen(false)}
              className="btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={submitGraph}
              className="btn-primary text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              创建图谱
            </button>
          </div>
        </div>
      </Modal>

      

      
    </>
  );
}
