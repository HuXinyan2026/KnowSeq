"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Lightbulb,
  Loader2,
  MessageSquare,
  Save,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  Wand2,
  XCircle,
} from "lucide-react";
import { GraphTree } from "@/components/GraphTree";
import { InlineMarkdown, Markdown } from "@/components/Markdown";
import {
  CLOUDBASE_MODE,
  explainWithCloudBase,
  questionWithCloudBase,
} from "@/lib/cloudbase";
import { aiHeaders, cn, readApiError, uid } from "@/lib/client-utils";
import { getPath, normalizeNameKey } from "@/lib/tree";
import type {
  ApiSettings,
  ExampleBankItem,
  ExampleItem,
  KnowledgeGraph,
  KnowledgeNode,
  PracticeQuestion,
  Subject,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
}

function gatherExamples(
  graph: KnowledgeGraph,
  node: KnowledgeNode,
  bank: ExampleBankItem[],
  selectedId: string,
) {
  const items: ExampleItem[] = [...(node.examples ?? [])];
  const seen = new Set(items.map((item) => normalizeNameKey(item.question)));

  for (const exampleNode of graph.nodes.filter(
    (item) => item.type === "example",
  )) {
    if (
      exampleNode.parent_id !== selectedId &&
      !normalizeNameKey(exampleNode.name).includes(normalizeNameKey(node.name))
    ) {
      continue;
    }
    for (const example of exampleNode.examples ?? []) {
      const key = normalizeNameKey(example.question);
      if (!seen.has(key)) {
        seen.add(key);
        items.push(example);
      }
    }
  }

  for (const example of bank) {
    if (example.graphId !== graph.id) continue;
    if (
      example.nodeId !== selectedId &&
      example.nodeName !== node.name
    ) {
      continue;
    }
    const key = normalizeNameKey(example.question);
    if (!seen.has(key)) {
      seen.add(key);
      items.push({
        id: example.id,
        question: example.question,
        answer: example.answer,
        source: example.source === "homework" ? "homework" : "manual",
        createdAt: example.createdAt,
      });
    }
  }

  return items;
}

function searchLocalExamples(
  graph: KnowledgeGraph,
  node: KnowledgeNode,
  bank: ExampleBankItem[],
) {
  const pool = gatherExamples(graph, node, bank, node.id);
  if (pool.length > 0) {
    return pool.slice(0, 4).map<PracticeQuestion>((item) => ({
      question: item.question,
      answer: item.answer,
      hint: item.hint ?? "",
      knowledgePoint: node.name,
    }));
  }

  const keyword = normalizeNameKey(node.name);
  const tokens = node.name
    .split(/[\s、，,·]+/)
    .map((part) => normalizeNameKey(part))
    .filter((part) => part.length >= 2);

  const candidates: PracticeQuestion[] = [];
  for (const exampleNode of graph.nodes.filter(
    (item) => item.type === "example",
  )) {
    for (const item of exampleNode.examples ?? []) {
      const haystack = normalizeNameKey(
        `${exampleNode.name}${item.question}`,
      );
      if (
        (keyword.length >= 2 && haystack.includes(keyword)) ||
        tokens.some((token) => haystack.includes(token))
      ) {
        candidates.push({
          question: item.question,
          answer: item.answer,
          hint: item.hint ?? "",
          knowledgePoint: exampleNode.name,
        });
      }
    }
  }
  for (const item of bank) {
    if (item.graphId !== graph.id) continue;
    const haystack = normalizeNameKey(
      `${item.nodeName ?? ""}${item.question}`,
    );
    if (
      (keyword.length >= 2 && haystack.includes(keyword)) ||
      tokens.some((token) => haystack.includes(token))
    ) {
      candidates.push({
        question: item.question,
        answer: item.answer,
        hint: "",
        knowledgePoint: item.nodeName,
      });
    }
  }

  const seen = new Set<string>();
  return candidates
    .filter((item) => {
      const key = normalizeNameKey(item.question);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 4);
}

export function KnowledgeTreeView({
  graph,
  subject,
  exampleBank,
  settings,
  onOpenSettings,
  notify,
  onGoWorkspace,
  onUpdateNode,
  onDeleteNode,
}: {
  graph: KnowledgeGraph | null;
  subject: Subject | null;
  exampleBank: ExampleBankItem[];
  settings: ApiSettings;
  onOpenSettings: () => void;
  notify: Notify;
  onGoWorkspace: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<KnowledgeNode>) => void;
  onDeleteNode: (nodeId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const [focusQuestion, setFocusQuestion] = useState("");
  const [chat, setChat] = useState<ChatBubble[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");
  const [similar, setSimilar] = useState<PracticeQuestion[]>([]);
  const [searched, setSearched] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<PracticeQuestion | null>(null);

  const nodes = graph?.nodes ?? [];
  const selected = useMemo(
    () => nodes.find((node) => node.id === selectedId) ?? null,
    [nodes, selectedId],
  );
  const path = useMemo(
    () => (selected ? getPath(nodes, selected.id) : []),
    [nodes, selected],
  );

  useEffect(() => {
    if (!graph) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !graph.nodes.some((node) => node.id === selectedId)) {
      const first = graph.nodes.find((node) => !node.parent_id) ?? graph.nodes[0];
      setSelectedId(first?.id ?? null);
    }
  }, [graph, selectedId]);

  useEffect(() => {
    setNoteDraft(selected?.note ?? "");
    setNoteSaved(false);
    setChat([]);
    setSimilar([]);
    setSearched(false);
    setGenerated(null);
    setChatError("");
    setFocusQuestion("");
  }, [selectedId]);

  const examples = useMemo(() => {
    if (!graph || !selected) return [];
    return gatherExamples(graph, selected, exampleBank, selected.id);
  }, [graph, selected, exampleBank]);

  const saveNote = () => {
    if (!selected) return;
    onUpdateNode(selected.id, { note: noteDraft.trim() });
    setNoteSaved(true);
    notify("success", "备注已保存", "悬浮在节点上即可查看。");
    window.setTimeout(() => setNoteSaved(false), 2200);
  };

  const searchSimilar = () => {
    if (!graph || !selected) return;
    const results = searchLocalExamples(graph, selected, exampleBank);
    setSimilar(results);
    setSearched(true);
    setGenerated(null);
    if (results.length === 0) {
      notify("info", "题库无相似题", "可以让 AI 现场生成一道。");
    }
  };

  const generateQuestion = async () => {
    if (!selected || !graph) return;
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "AI 出题会调用文本模型。");
      onOpenSettings();
      return;
    }
    setGenerating(true);
    setChatError("");
    try {
      let data: PracticeQuestion;
      if (CLOUDBASE_MODE) {
        data = await questionWithCloudBase({
          node: selected.name,
          path: path.map((item) => item.name),
          examples: examples.slice(0, 3).map((item) => item.question),
        });
      } else {
        const response = await fetch("/api/question", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...aiHeaders(settings),
          },
          body: JSON.stringify({
            node: selected.name,
            path: path.map((item) => item.name),
            examples: examples.slice(0, 3).map((item) => item.question),
          }),
        });
        if (!response.ok) throw new Error(await readApiError(response));
        const payload = (await response.json()) as { data: PracticeQuestion };
        data = payload.data;
      }
      setGenerated(data);
      const example: ExampleItem = {
        id: uid("example"),
        question: data.question,
        answer: data.answer,
        hint: data.hint,
        source: "ai",
        createdAt: new Date().toISOString(),
      };
      onUpdateNode(selected.id, {
        examples: [...(selected.examples ?? []), example],
      });
      notify("success", "AI 已现场编题", "已加入当前知识点的例题列表。");
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "出题失败，请重试。";
      setChatError(message);
      notify("error", "出题失败", message);
    } finally {
      setGenerating(false);
    }
  };

  const sendChat = async () => {
    if (!selected) return;
    const question =
      focusQuestion.trim() || `请用定义、直觉和一个例子讲清「${selected.name}」。`;
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "AI 对话会调用文本模型。");
      onOpenSettings();
      return;
    }

    setChat((current) => [
      ...current,
      { id: uid("chat"), role: "user", content: question },
    ]);
    setFocusQuestion("");
    setChatLoading(true);
    setChatError("");

    try {
      let data: {
        answer: string;
        keyPoints: string[];
        example: string;
      };
      if (CLOUDBASE_MODE) {
        data = await explainWithCloudBase({
          node: selected.name,
          path: path.map((item) => item.name),
          question,
        });
      } else {
        const response = await fetch("/api/explain", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...aiHeaders(settings),
          },
          body: JSON.stringify({
            node: selected.name,
            path: path.map((item) => item.name),
            question,
          }),
        });
        if (!response.ok) throw new Error(await readApiError(response));
        const payload = (await response.json()) as {
          data: {
            answer: string;
            keyPoints: string[];
            example: string;
          };
        };
        data = payload.data;
      }
      const content = [
        data.answer,
        data.keyPoints.length
          ? `\n\n**关键点**\n${data.keyPoints
              .map((item) => `- ${item}`)
              .join("\n")}`
          : "",
        data.example ? `\n\n**例题**\n${data.example}` : "",
      ].join("");
      setChat((current) => [
        ...current,
        { id: uid("chat"), role: "assistant", content },
      ]);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "AI 对话失败，请重试。";
      setChatError(message);
      setChat((current) => [
        ...current,
        {
          id: uid("chat"),
          role: "assistant",
          content: `本轮回答失败：${message}`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1650px] px-3 pb-8 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Knowledge Map
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            知识树 · <span className="text-brand-700">{graph?.name ?? "未选择图谱"}</span>
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-gray-500">
            默认展开第一层，点击节点右侧的 + 逐层展开。树状布局彻底避免知识块遮挡。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {subject && (
            <span className="chip">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: subject.color }}
              />
              {subject.name}
            </span>
          )}
          <span className="chip">
            <BookOpen className="h-3 w-3" />
            {nodes.filter((node) => node.type !== "example").length} 个知识点
          </span>
          <span className="chip border-amber-200 bg-amber-50 text-amber-700">
            <Lightbulb className="h-3 w-3" />
            {nodes.filter((node) => node.type === "example").length} 道例题
          </span>
        </div>
      </div>

      {!graph || nodes.length === 0 ? (
        <div className="card flex min-h-[520px] flex-col items-center justify-center overflow-hidden px-6 text-center">
          <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
            <BookOpen className="h-7 w-7" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-gray-900">
            {graph ? "这个图谱还没有内容" : "先在左侧选择一个图谱"}
          </h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-500">
            从工作台上传资料，把知识点与例题导入当前图谱。
          </p>
          <button
            type="button"
            onClick={onGoWorkspace}
            className="btn-primary mt-5 text-xs"
          >
            去工作台导入资料
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_430px]">
          <section className="card h-[610px] overflow-hidden p-0 xl:h-[calc(100vh-172px)] xl:min-h-[620px]">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-gray-800">
                  逻辑树视图
                </h2>
                <p className="mt-0.5 text-[10px] text-gray-400">
                  点击 + 展开 · 悬浮查看备注 · 拖动/滚轮缩放
                </p>
              </div>
              <span className="chip-green">
                <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-brand-500" />
                XMind Style
              </span>
            </div>
            <div className="h-[calc(100%-61px)]">
              <GraphTree
                nodes={nodes}
                selectedId={selectedId}
                graphId={graph.id}
                onSelect={(node) => setSelectedId(node.id)}
              />
            </div>
          </section>

          <aside className="card flex h-[760px] flex-col overflow-hidden xl:h-[calc(100vh-172px)] xl:min-h-[620px]">
            {selected ? (
              <>
                <div className="border-b border-gray-100 px-4 pb-3.5 pt-4">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[9px] text-gray-400">
                    {path.map((node, index) => (
                      <span key={node.id} className="flex items-center gap-1">
                        {index > 0 && <ChevronRight className="h-2.5 w-2.5" />}
                        <span
                          className={cn(
                            "max-w-[120px] truncate",
                            index === path.length - 1 &&
                              "font-semibold text-brand-700",
                          )}
                        >
                          {node.name}
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-lg font-bold tracking-tight text-gray-900">
                          {selected.name}
                        </h2>
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[8px] font-semibold",
                            selected.type === "example"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-brand-50 text-brand-700",
                          )}
                        >
                          {selected.type === "example" ? "例题" : "知识点"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-gray-400">
                        {selected.type === "example"
                          ? "例题节点 · 可查看完整题目与答案"
                          : `${nodes.filter((node) => node.parent_id === selected.id).length} 个直接下级`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const childCount = nodes.filter(
                          (node) => node.parent_id === selected.id,
                        ).length;
                        if (
                          !window.confirm(
                            childCount > 0
                              ? `确定删除「${selected.name}」及其下 ${childCount} 个直接下级吗？`
                              : `确定删除「${selected.name}」吗？`,
                          )
                        ) {
                          return;
                        }
                        onDeleteNode(selected.id);
                        setSelectedId(null);
                        notify("success", "已删除节点");
                      }}
                      className="rounded-lg p-1.5 text-gray-300 transition hover:bg-rose-50 hover:text-rose-600"
                      aria-label="删除当前节点"
                      title="删除当前节点及其子节点"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
                  <section className="border-b border-gray-100 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                        <StickyNote className="h-3.5 w-3.5 text-brand-600" />
                        备注
                      </p>
                      {noteSaved && (
                        <span className="flex items-center gap-1 text-[9px] text-brand-600">
                          <CheckCircle2 className="h-3 w-3" />
                          已保存
                        </span>
                      )}
                    </div>
                    <textarea
                      value={noteDraft}
                      onChange={(event) => {
                        setNoteDraft(event.target.value);
                        setNoteSaved(false);
                      }}
                      rows={3}
                      placeholder="给这个知识点写一条提醒，例如：换元后别忘记回代……"
                      className="input resize-none text-[11px] leading-relaxed"
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <p className="text-[9px] text-gray-400">
                        鼠标悬浮节点即可查看备注
                      </p>
                      <button
                        type="button"
                        onClick={saveNote}
                        className="btn-secondary px-3 py-1.5 text-[10px]"
                      >
                        <Save className="h-3 w-3" />
                        保存备注
                      </button>
                    </div>
                  </section>

                  <section className="border-b border-gray-100 p-4">
                    <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                      <BookMarked className="h-3.5 w-3.5 text-brand-600" />
                      {selected.type === "example" ? "题目与答案" : "定义 / 性质 / 定理 / 公式"}
                    </p>
                    {selected.type === "example" ? (
                      <div className="space-y-2">
                        {(selected.examples ?? []).length === 0 ? (
                          <p className="rounded-lg bg-gray-50 p-3 text-[11px] text-gray-400">
                            暂无题目内容。
                          </p>
                        ) : (
                          (selected.examples ?? []).map((example) => (
                            <div
                              key={example.id}
                              className="rounded-xl border border-amber-100 bg-amber-50/50 p-3"
                            >
                              <p className="text-[11px] font-semibold leading-relaxed text-gray-800">
                                {example.question}
                              </p>
                              <p className="mt-1.5 border-t border-amber-100 pt-1.5 text-[10px] leading-relaxed text-gray-600">
                                <span className="font-semibold text-amber-700">
                                  答案：
                                </span>
                                {example.answer}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {selected.definition ? (
                          <Markdown
                            content={selected.definition}
                            className="text-[11px]"
                          />
                        ) : (
                          <p className="rounded-lg bg-gray-50 p-3 text-[11px] text-gray-400">
                            还没有定义，试试在下方 AI 对话中提问。
                          </p>
                        )}
                        {selected.properties &&
                          selected.properties.length > 0 && (
                            <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3">
                              <p className="mb-1.5 text-[9px] font-bold text-brand-800">
                                关键性质
                              </p>
                              <ul className="space-y-1">
                                {selected.properties.map((property, index) => (
                                  <li
                                    key={index}
                                    className="flex gap-1.5 text-[10px] leading-relaxed text-gray-600"
                                  >
                                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand-500" />
                                    <InlineMarkdown content={property} />
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        {selected.theorems && selected.theorems.length > 0 && (
                          <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3">
                            <p className="mb-1.5 text-[9px] font-bold text-blue-800">
                              定理 / 推论
                            </p>
                            <ul className="space-y-1">
                              {selected.theorems.map((theorem, index) => (
                                <li
                                  key={index}
                                  className="flex gap-1.5 text-[10px] leading-relaxed text-gray-600"
                                >
                                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-blue-500" />
                                  <InlineMarkdown content={theorem} />
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {selected.formulas && selected.formulas.length > 0 && (
                          <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-3">
                            <p className="mb-1.5 text-[9px] font-bold text-violet-800">
                              重要公式
                            </p>
                            <div className="space-y-1.5">
                              {selected.formulas.map((formula, index) => (
                                <div
                                  key={index}
                                  className="overflow-x-auto rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] text-gray-700"
                                >
                                  <InlineMarkdown content={formula} />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  <section className="border-b border-gray-100 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                        <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                        例题列表
                        <span className="text-[9px] font-normal text-gray-400">
                          {examples.length}
                        </span>
                      </p>
                    </div>
                    {examples.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-[10px] text-gray-400">
                        暂无例题。完成作业批改或让 AI 现场编题后会自动收录。
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {examples.slice(0, 5).map((example, index) => (
                          <details
                            key={example.id}
                            className="group rounded-xl border border-gray-200 bg-white p-2.5"
                          >
                            <summary className="cursor-pointer list-none text-[10px] font-semibold leading-relaxed text-gray-700 marker:hidden">
                              <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded bg-amber-50 text-[8px] text-amber-700">
                                {index + 1}
                              </span>
                              <InlineMarkdown content={example.question} />
                            </summary>
                            <div className="mt-2 border-t border-gray-100 pt-2 text-[10px] leading-relaxed text-gray-600">
                              <span className="font-semibold text-brand-700">
                                答案：
                              </span>
                              <InlineMarkdown content={example.answer} />
                              {example.source && (
                                <span className="ml-1.5 rounded bg-gray-100 px-1 py-0.5 text-[8px] text-gray-400">
                                  {example.source === "homework"
                                    ? "作业批改"
                                    : example.source === "ai"
                                      ? "AI 生成"
                                      : example.source === "courseware"
                                        ? "课件"
                                        : "题库"}
                                </span>
                              )}
                            </div>
                          </details>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="border-b border-gray-100 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                        <Search className="h-3.5 w-3.5 text-blue-500" />
                        相似题检索
                      </p>
                      <button
                        type="button"
                        onClick={searchSimilar}
                        className="rounded-lg bg-blue-50 px-2.5 py-1 text-[9px] font-semibold text-blue-700 transition hover:bg-blue-100"
                      >
                        检索题库
                      </button>
                    </div>
                    {!searched ? (
                      <p className="text-[10px] leading-relaxed text-gray-400">
                        从当前图谱的例题节点与例题库中，检索与「{selected.name}」相近的题目。
                      </p>
                    ) : similar.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/60 p-3.5 text-center">
                        <CircleHelp className="mx-auto h-5 w-5 text-gray-300" />
                        <p className="mt-1.5 text-[11px] font-semibold text-gray-600">
                          题库无相似题
                        </p>
                        <p className="mt-0.5 text-[9px] text-gray-400">
                          换个思路，让 AI 现场为你编一道。
                        </p>
                        <button
                          type="button"
                          onClick={() => void generateQuestion()}
                          disabled={generating}
                          className="btn-primary mt-2.5 px-3 py-1.5 text-[10px]"
                        >
                          {generating ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          ✨ 让 AI 现场编题
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {similar.map((item, index) => (
                          <details
                            key={index}
                            className="rounded-xl border border-blue-100 bg-blue-50/30 p-2.5"
                          >
                            <summary className="cursor-pointer list-none text-[10px] font-semibold leading-relaxed text-gray-700 marker:hidden">
                              <span className="mr-1.5 text-blue-500">Q{index + 1}</span>
                              <InlineMarkdown content={item.question} />
                            </summary>
                            <div className="mt-2 border-t border-blue-100 pt-1.5 text-[10px] leading-relaxed text-gray-600">
                              {item.hint && (
                                <p className="mb-1 text-amber-700">
                                  提示：{item.hint}
                                </p>
                              )}
                              <span className="font-semibold text-blue-700">
                                答案：
                              </span>
                              <InlineMarkdown content={item.answer} />
                            </div>
                          </details>
                        ))}
                      </div>
                    )}

                    {generated && (
                      <div className="mt-2 rounded-xl border border-brand-200 bg-brand-50/60 p-3">
                        <p className="mb-1 flex items-center gap-1 text-[9px] font-bold text-brand-700">
                          <Wand2 className="h-3 w-3" />
                          AI 现场编题
                        </p>
                        <p className="text-[10px] font-semibold leading-relaxed text-gray-800">
                          <InlineMarkdown content={generated.question} />
                        </p>
                        <p className="mt-1.5 border-t border-brand-100 pt-1.5 text-[10px] leading-relaxed text-gray-600">
                          <span className="font-semibold text-brand-700">
                            答案：
                          </span>
                          <InlineMarkdown content={generated.answer} />
                        </p>
                      </div>
                    )}
                  </section>

                  <section className="p-4">
                    <div className="mb-2 flex items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 text-brand-600" />
                      <p className="text-[11px] font-bold text-gray-700">
                        AI 对话
                      </p>
                      <span className="ml-auto text-[8px] text-gray-400">
                        {settings.textModel || "未配置模型"}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {chat.length === 0 && (
                        <div className="rounded-xl bg-gray-50 p-3 text-[10px] leading-relaxed text-gray-500">
                          围绕「{selected.name}」提问，AI 会结合知识路径回答。
                        </div>
                      )}
                      {chat.map((bubble) => (
                        <div
                          key={bubble.id}
                          className={cn(
                            "rounded-xl px-3 py-2",
                            bubble.role === "user"
                              ? "ml-8 bg-brand-600 text-white"
                              : "mr-2 border border-gray-100 bg-white",
                          )}
                        >
                          {bubble.role === "user" ? (
                            <p className="text-[10px] leading-relaxed">
                              {bubble.content}
                            </p>
                          ) : (
                            <Markdown
                              content={bubble.content}
                              className="text-[10px]"
                            />
                          )}
                        </div>
                      ))}
                      {chatLoading && (
                        <div className="flex items-center gap-2 rounded-xl border border-brand-100 bg-brand-50/60 px-3 py-2 text-[10px] text-brand-700">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          正在组织回答…
                        </div>
                      )}
                      {chatError && (
                        <p className="flex items-start gap-1.5 rounded-lg bg-rose-50 p-2 text-[9px] leading-relaxed text-rose-700">
                          <XCircle className="mt-0.5 h-3 w-3 shrink-0" />
                          {chatError}
                        </p>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        value={focusQuestion}
                        onChange={(event) => setFocusQuestion(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !chatLoading) {
                            event.preventDefault();
                            void sendChat();
                          }
                        }}
                        placeholder="追问这个知识点…"
                        className="input min-w-0 flex-1 py-2 text-[10px]"
                      />
                      <button
                        type="button"
                        onClick={() => void sendChat()}
                        disabled={chatLoading}
                        className="btn-primary h-9 w-9 shrink-0 p-0"
                        aria-label="发送问题"
                      >
                        {chatLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </section>
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <BookOpen className="h-8 w-8 text-gray-300" />
                <p className="mt-2 text-sm text-gray-500">
                  在左侧选择一个节点
                </p>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
