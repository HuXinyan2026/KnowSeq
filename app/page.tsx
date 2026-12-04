"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnalyticsView } from "@/components/AnalyticsView";
import { CoursewareView } from "@/components/CoursewareView";
import { Header } from "@/components/Header";
import { HomeworkView } from "@/components/HomeworkView";
import { KnowledgeTreeView } from "@/components/KnowledgeTreeView";
import { MistakeBookView } from "@/components/MistakeBookView";
import { SettingsModal } from "@/components/SettingsModal";
import { Sidebar } from "@/components/Sidebar";
import { ToastStack, type ToastItem } from "@/components/Toast";
import { TypicalQuestionsView } from "@/components/TypicalQuestionsView";
import { WorkspaceView } from "@/components/WorkspaceView";
import { uid } from "@/lib/client-utils";
import {
  createEmptyLibrary,
  loadLibrary,
  loadMistakes,
  loadReport,
  loadSettings,
  loadTypicalQuestions,
  saveLibrary,
  saveMistakes,
  saveReport,
  saveSettings,
  saveTypicalQuestions,
} from "@/lib/storage";
import {
  addExamplesToNode,
  applyKnowledgeMerge,
  findBestNodeMatch,
  removeSubtree,
  updateNode,
} from "@/lib/tree";
import {
  DEFAULT_SETTINGS,
  type ApiSettings,
  type ExampleBankItem,
  type KnowledgeNode,
  type MistakeRecord,
  type StudyLibrary,
  type StudyReport,
  type TypicalQuestion,
  type ViewKey,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

export default function HomePage() {
  const [activeView, setActiveView] = useState<ViewKey>("workspace");
  const [visitedViews, setVisitedViews] = useState<Set<ViewKey>>(
    new Set(["workspace"]),
  );
  const [settings, setSettings] = useState<ApiSettings>(DEFAULT_SETTINGS);
  const [library, setLibrary] = useState<StudyLibrary>(() =>
    createEmptyLibrary(),
  );
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [typicalQuestions, setTypicalQuestions] = useState<TypicalQuestion[]>(
    [],
  );
  const [report, setReport] = useState<StudyReport | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSettings(loadSettings());
    setLibrary(loadLibrary());
    setMistakes(loadMistakes());
    setTypicalQuestions(loadTypicalQuestions());
    setReport(loadReport());
    setReady(true);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback<Notify>((kind, title, description) => {
    const id = uid("toast");
    setToasts((current) => [
      ...current.slice(-3),
      { id, kind, title, description },
    ]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4800);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!saveLibrary(library)) {
      notify(
        "warning",
        "图谱本地保存失败",
        "浏览器存储空间可能已满。当前会话仍可使用，刷新前建议导出重要内容。",
      );
    }
  }, [library, ready, notify]);

  const activeGraph = useMemo(
    () =>
      library.graphs.find((graph) => graph.id === library.activeGraphId) ??
      null,
    [library],
  );
  const activeSubject = useMemo(
    () =>
      library.subjects.find(
        (subject) => subject.id === library.activeSubjectId,
      ) ?? null,
    [library],
  );
  const graphNodes = activeGraph?.nodes ?? [];
  const knowledgeCount = graphNodes.filter(
    (node) => node.type !== "example",
  ).length;

  const updateSettings = (next: ApiSettings) => {
    setSettings(next);
    const saved = saveSettings(next);
    setSettingsOpen(false);
    notify(
      saved ? "success" : "warning",
      saved ? "设置已保存" : "设置只在本次会话生效",
      saved
        ? "API Key 已存入当前浏览器。现在可以开始解析资料了。"
        : "浏览器本地存储不可用，请检查隐私模式或存储空间。",
    );
  };

  const handleViewChange = (view: ViewKey) => {
    setActiveView(view);
    setVisitedViews((current) => {
      if (current.has(view)) return current;
      const next = new Set(current);
      next.add(view);
      return next;
    });
    setSidebarOpen(false);
    setToasts([]);
  };

  const selectSubject = (subjectId: string) => {
    setLibrary((current) => {
      const firstGraph =
        current.graphs.find((graph) => graph.subjectId === subjectId) ?? null;
      return {
        ...current,
        activeSubjectId: subjectId,
        activeGraphId: firstGraph?.id ?? "",
      };
    });
  };

  const selectGraph = (graphId: string) => {
    setLibrary((current) => {
      const graph = current.graphs.find((item) => item.id === graphId);
      return {
        ...current,
        activeGraphId: graphId,
        activeSubjectId: graph?.subjectId ?? current.activeSubjectId,
      };
    });
  };

  const createSubject = (name: string, color: string) => {
    const subjectId = uid("subj");
    const graphId = uid("graph");
    const now = new Date().toISOString();
    setLibrary((current) => ({
      ...current,
      subjects: [
        ...current.subjects,
        { id: subjectId, name, color, createdAt: now },
      ],
      graphs: [
        ...current.graphs,
        {
          id: graphId,
          subjectId,
          name: "默认图谱",
          nodes: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      activeSubjectId: subjectId,
      activeGraphId: graphId,
    }));
    notify("success", "科目已创建", `「${name}」已创建，并附带一个空白图谱。`);
  };

  const createGraph = (name: string) => {
    if (!activeSubject) {
      notify("warning", "请先创建一个科目");
      return;
    }
    const graphId = uid("graph");
    const now = new Date().toISOString();
    setLibrary((current) => ({
      ...current,
      graphs: [
        ...current.graphs,
        {
          id: graphId,
          subjectId: activeSubject.id,
          name,
          nodes: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      activeSubjectId: activeSubject.id,
      activeGraphId: graphId,
    }));
    notify("success", "图谱已创建", `「${name}」已添加到 ${activeSubject.name}。`);
  };

  const renameSubject = (subjectId: string, name: string, color: string) => {
    setLibrary((current) => ({
      ...current,
      subjects: current.subjects.map((subject) =>
        subject.id === subjectId ? { ...subject, name, color } : subject,
      ),
    }));
  };

  const deleteSubject = (subjectId: string) => {
    setLibrary((current) => {
      const subjects = current.subjects.filter(
        (subject) => subject.id !== subjectId,
      );
      const graphs = current.graphs.filter(
        (graph) => graph.subjectId !== subjectId,
      );
      const graphIds = new Set(graphs.map((graph) => graph.id));
      const activeSubjectId =
        current.activeSubjectId === subjectId
          ? (subjects[0]?.id ?? "")
          : current.activeSubjectId;
      const activeGraphId = graphIds.has(current.activeGraphId)
        ? current.activeGraphId
        : (graphs.find((graph) => graph.subjectId === activeSubjectId)?.id ??
          "");
      return {
        ...current,
        subjects,
        graphs,
        activeSubjectId,
        activeGraphId,
        exampleBank: current.exampleBank.filter((item) =>
          graphIds.has(item.graphId),
        ),
      };
    });
  };

  const renameGraph = (graphId: string, name: string) => {
    setLibrary((current) => ({
      ...current,
      graphs: current.graphs.map((graph) =>
        graph.id === graphId
          ? { ...graph, name, updatedAt: new Date().toISOString() }
          : graph,
      ),
    }));
  };

  const deleteGraph = (graphId: string) => {
    setLibrary((current) => {
      const graphs = current.graphs.filter((graph) => graph.id !== graphId);
      const activeGraphId =
        current.activeGraphId === graphId
          ? (graphs.find(
              (graph) => graph.subjectId === current.activeSubjectId,
            )?.id ?? "")
          : current.activeGraphId;
      return {
        ...current,
        graphs,
        activeGraphId,
        exampleBank: current.exampleBank.filter(
          (item) => item.graphId !== graphId,
        ),
      };
    });
  };

  const deleteGraphNode = (nodeId: string) => {
    setLibrary((current) => {
      if (!current.activeGraphId) return current;
      return {
        ...current,
        graphs: current.graphs.map((graph) =>
          graph.id === current.activeGraphId
            ? {
                ...graph,
                nodes: removeSubtree(graph.nodes, nodeId),
                updatedAt: new Date().toISOString(),
              }
            : graph,
        ),
      };
    });
  };

  const updateGraphNodes = (nodes: KnowledgeNode[]) => {    setLibrary((current) => {
      if (!current.activeGraphId) return current;
      return {
        ...current,
        graphs: current.graphs.map((graph) =>
          graph.id === current.activeGraphId
            ? { ...graph, nodes, updatedAt: new Date().toISOString() }
            : graph,
        ),
      };
    });
  };

  const updateGraphNode = (
    nodeId: string,
    patch: Partial<KnowledgeNode>,
  ) => {
    setLibrary((current) => {
      if (!current.activeGraphId) return current;
      return {
        ...current,
        graphs: current.graphs.map((graph) =>
          graph.id === current.activeGraphId
            ? {
                ...graph,
                nodes: updateNode(graph.nodes, nodeId, patch),
                updatedAt: new Date().toISOString(),
              }
            : graph,
        ),
      };
    });
  };

  const importCoursewareNodes = (nodes: KnowledgeNode[]) => {
    setLibrary((current) => {
      if (!current.activeGraphId) return current;
      return {
        ...current,
        graphs: current.graphs.map((graph) =>
          graph.id === current.activeGraphId
            ? {
                ...graph,
                nodes: applyKnowledgeMerge(
                  graph.nodes,
                  nodes,
                  new Set(nodes.map((node) => node.id)),
                ),
                updatedAt: new Date().toISOString(),
              }
            : graph,
        ),
      };
    });
  };

  const collectHomeworkExamples = (items: ExampleBankItem[]) => {
    setLibrary((current) => {
      if (!current.activeGraphId) {
        return {
          ...current,
          exampleBank: [...items, ...current.exampleBank].slice(0, 240),
        };
      }
      const graph = current.graphs.find(
        (item) => item.id === current.activeGraphId,
      );
      if (!graph) return current;

      let nodes = graph.nodes;
      const bank = [...current.exampleBank];
      const seenQuestions = new Set(
        bank.map(
          (item) =>
            `${item.graphId}::${item.question.trim().toLowerCase()}`,
        ),
      );

      for (const item of items) {
        const key = `${item.graphId}::${item.question.trim().toLowerCase()}`;
        if (seenQuestions.has(key)) continue;
        seenQuestions.add(key);

        const match = findBestNodeMatch(nodes, item.nodeName ?? "");
        const nextItem = match ? { ...item, nodeId: match.id } : item;
        bank.unshift(nextItem);

        if (match) {
          nodes = addExamplesToNode(nodes, match.id, [
            {
              id: uid("example"),
              question: item.question,
              answer: item.answer,
              source: "homework",
              createdAt: item.createdAt,
            },
          ]);
        }
      }

      return {
        ...current,
        exampleBank: bank.slice(0, 240),
        graphs: current.graphs.map((entry) =>
          entry.id === graph.id
            ? { ...entry, nodes, updatedAt: new Date().toISOString() }
            : entry,
        ),
      };
    });
  };

  const updateMistakes = (next: MistakeRecord[]) => {
    setMistakes(next);
    const saved = saveMistakes(next);
    if (!saved && ready) {
      notify(
        "warning",
        "错题本存储空间不足",
        "图片会占用较多本地空间。可删除旧错题后重试，当前会话内仍可查看。",
      );
    }
    if (next.length === 0) {
      setReport(null);
      saveReport(null);
    }
  };

  const updateReport = (next: StudyReport) => {
    setReport(next);
    saveReport(next);
  };

  const addTypicalQuestions = (items: TypicalQuestion[]) => {
    if (items.length === 0) return;
    const keys = new Set(
      typicalQuestions.map((item) => item.question.trim().toLowerCase()),
    );
    const fresh = items.filter((item) => {
      const key = item.question.trim().toLowerCase();
      if (!key || keys.has(key)) return false;
      keys.add(key);
      return true;
    });
    if (fresh.length === 0) {
      notify("info", "典型题库中已有这道题");
      return;
    }
    const next = [...fresh, ...typicalQuestions].slice(0, 120);
    setTypicalQuestions(next);
    const saved = saveTypicalQuestions(next);
    if (!saved) {
      notify("warning", "典型题库保存失败", "浏览器本地存储空间可能不足。");
    }
    notify("success", `已存入典型题库 ${fresh.length} 题`);
  };

  const deleteTypicalQuestion = (id: string) => {
    const next = typicalQuestions.filter((item) => item.id !== id);
    setTypicalQuestions(next);
    saveTypicalQuestions(next);
  };

  const updateTypicalQuestion = (
    id: string,
    patch: Partial<TypicalQuestion>,
  ) => {
    const next = typicalQuestions.map((item) =>
      item.id === id ? { ...item, ...patch } : item,
    );
    setTypicalQuestions(next);
    saveTypicalQuestions(next);
  };

  const saveWrongQuestions = (records: MistakeRecord[]) => {
    if (records.length === 0) return;
    const keys = new Set(
      mistakes.map(
        (item) =>
          `${item.question.trim().toLowerCase()}|${item.createdAt.slice(0, 10)}`,
      ),
    );
    const fresh = records.filter((item) => {
      const key = `${item.question.trim().toLowerCase()}|${item.createdAt.slice(0, 10)}`;
      if (!item.question.trim() || keys.has(key)) return false;
      keys.add(key);
      return true;
    });
    if (fresh.length === 0) return;
    const next = [...fresh, ...mistakes].slice(0, 40);
    setMistakes(next);
    const saved = saveMistakes(next);
    if (!saved) {
      notify(
        "warning",
        "错题本保存失败",
        "浏览器本地存储空间可能不足。",
      );
    }
  };

  const contextLabel =
    activeSubject && activeGraph
      ? `${activeSubject.name} · ${activeGraph.name}`
      : undefined;

  return (
    <div className="min-h-screen">
      <Sidebar
        subjects={library.subjects}
        graphs={library.graphs}
        activeSubjectId={library.activeSubjectId}
        activeGraphId={library.activeGraphId}
        configured={Boolean(settings.apiKey)}
        mobileOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelectSubject={selectSubject}
        onSelectGraph={selectGraph}
        onCreateSubject={createSubject}
        onCreateGraph={createGraph}
        onRenameSubject={renameSubject}
        onDeleteSubject={deleteSubject}
        onRenameGraph={renameGraph}
        onDeleteGraph={deleteGraph}
      />

      <div className="flex min-h-screen flex-col lg:pl-[274px]">
        <Header
          active={activeView}
          onChange={handleViewChange}
          configured={Boolean(settings.apiKey)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenSidebar={() => setSidebarOpen(true)}
          contextLabel={contextLabel}
        />

        <main className="flex-1">
          <div hidden={activeView !== "workspace"}>
            <WorkspaceView
              settings={settings}
              knowledge={graphNodes}
              graphName={activeGraph?.name}
              onKnowledgeChange={updateGraphNodes}
              onOpenSettings={() => setSettingsOpen(true)}
              notify={notify}
            />
          </div>

          {visitedViews.has("knowledge") && (
            <div hidden={activeView !== "knowledge"}>
              <KnowledgeTreeView
                graph={activeGraph}
                subject={activeSubject}
                exampleBank={library.exampleBank}
                settings={settings}
                onOpenSettings={() => setSettingsOpen(true)}
                notify={notify}
                onGoWorkspace={() => handleViewChange("workspace")}
                onUpdateNode={updateGraphNode}
                onDeleteNode={deleteGraphNode}
              />
            </div>
          )}

          {visitedViews.has("mistakes") && (
            <div hidden={activeView !== "mistakes"}>
              <MistakeBookView
                mistakes={mistakes}
                onMistakesChange={updateMistakes}
                settings={settings}
                onOpenSettings={() => setSettingsOpen(true)}
                notify={notify}
              />
            </div>
          )}

          {visitedViews.has("homework") && (
            <div hidden={activeView !== "homework"}>
              <HomeworkView
                settings={settings}
                activeGraph={activeGraph}
                exampleBank={library.exampleBank}
                onOpenSettings={() => setSettingsOpen(true)}
                onCollectExamples={collectHomeworkExamples}
                onSaveWrongQuestions={saveWrongQuestions}
                onSaveTypicalQuestions={addTypicalQuestions}
                notify={notify}
              />
            </div>
          )}

          {visitedViews.has("courseware") && (
            <div hidden={activeView !== "courseware"}>
              <CoursewareView
                settings={settings}
                activeGraph={activeGraph}
                activeSubject={activeSubject}
                onOpenSettings={() => setSettingsOpen(true)}
                onImport={importCoursewareNodes}
                onGoKnowledge={() => handleViewChange("knowledge")}
                notify={notify}
              />
            </div>
          )}

          {visitedViews.has("typical") && (
            <div hidden={activeView !== "typical"}>
              <TypicalQuestionsView
                questions={typicalQuestions}
                settings={settings}
                onDelete={deleteTypicalQuestion}
                onUpdate={updateTypicalQuestion}
                onGoHomework={() => handleViewChange("homework")}
                notify={notify}
              />
            </div>
          )}

          {visitedViews.has("analytics") && (
            <div hidden={activeView !== "analytics"}>
              <AnalyticsView
                mistakes={mistakes}
                report={report}
                onReportChange={updateReport}
                settings={settings}
                exampleBank={library.exampleBank}
                onOpenSettings={() => setSettingsOpen(true)}
                notify={notify}
                knowledgeCount={knowledgeCount}
                onGoMistakes={() => handleViewChange("mistakes")}
              />
            </div>
          )}
        </main>

        <footer className="no-print border-t border-gray-200/70 bg-white/50">
          <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-2 px-4 py-4 text-[9px] text-gray-400 sm:flex-row sm:px-6">
            <p>知序 · AI 个性化学习助手 · 数据保存在你的浏览器</p>
            <p>真实解析 · 真实模型调用 · 学情趋势含演示数据</p>
          </div>
        </footer>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSave={updateSettings}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
