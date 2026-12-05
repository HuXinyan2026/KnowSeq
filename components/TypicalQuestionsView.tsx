"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookMarked,
  ImageIcon,
  Loader2,
  Search,
  Sparkles,
  Star,
  Trash2,
  ZoomIn,
} from "lucide-react";
import { ImageLightbox, TextLightbox } from "@/components/Lightbox";
import { InlineMarkdown } from "@/components/Markdown";
import { aiHeaders, formatDate, readApiError } from "@/lib/client-utils";
import type { ApiSettings, TypicalQuestion } from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

export function TypicalQuestionsView({
  questions,
  settings,
  onDelete,
  onUpdate,
  onGoHomework,
  notify,
}: {
  questions: TypicalQuestion[];
  settings: ApiSettings;
  onDelete: (id: string) => void;
  onUpdate: (id: string, patch: Partial<TypicalQuestion>) => void;
  onGoHomework: () => void;
  notify: Notify;
}) {
  const [query, setQuery] = useState("");
  const [image, setImage] = useState<TypicalQuestion | null>(null);
  const [answer, setAnswer] = useState<TypicalQuestion | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return questions;
    return questions.filter((item) =>
      `${item.question} ${item.answer} ${item.explanation} ${item.knowledgePoint}`
        .toLowerCase()
        .includes(keyword),
    );
  }, [questions, query]);

  const handleDelete = (item: TypicalQuestion) => {
    if (!window.confirm("确定从典型题库删除这道题吗？")) return;
    onDelete(item.id);
    notify("success", "已从典型题库移除");
  };

  const generateAnswer = async (item: TypicalQuestion) => {
    if (!settings.apiKey) {
      notify("warning", "需要先配置 API Key", "生成答案需要调用文本模型。");
      return;
    }
    setGeneratingId(item.id);
    try {
      const response = await fetch("/api/answer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...aiHeaders(settings),
        },
        body: JSON.stringify({
          question: item.question,
          knowledgePoint: item.knowledgePoint,
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const payload = (await response.json()) as {
        data: { answer: string; explanation: string };
      };
      onUpdate(item.id, {
        answer: payload.data.answer,
        explanation: payload.data.explanation,
      });
      setAnswer((current) =>
        current && current.id === item.id
          ? {
              ...current,
              answer: payload.data.answer,
              explanation: payload.data.explanation,
            }
          : current,
      );
      notify("success", "答案已生成", "已保存到本地题库。");
    } catch (caught) {
      notify(
        "error",
        "生成失败",
        caught instanceof Error ? caught.message : "请稍后重试。",
      );
    } finally {
      setGeneratingId(null);
    }
  };

  const openAnswer = (item: TypicalQuestion) => {
    if (!item.answer) {
      void generateAnswer(item);
      return;
    }
    setAnswer(item);
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-10 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Typical Questions
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            典型题库 · 把值得复盘的题目留下来。
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
            作业中识别到的题目可以按需选择加入，不必整份作业全对；只保留题目，答案由 AI 按需生成。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip-green">
            <Star className="h-3 w-3" />
            {questions.length} 道典型题
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜题目 / 知识点"
              className="input w-48 py-2 pl-8 text-[10px]"
            />
          </div>
        </div>
      </div>

      {questions.length === 0 ? (
        <div className="card flex min-h-[500px] flex-col items-center justify-center px-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-600 shadow-card">
            <BookMarked className="h-7 w-7" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-gray-900">
            典型题库还是空的
          </h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-gray-500">
            去作业录入上传并批改作业，勾选想保留的题目后点击「加入典型题库」；答案会在查看时由 AI 生成。
          </p>
          <button
            type="button"
            onClick={onGoHomework}
            className="btn-primary mt-5 text-xs"
          >
            去作业录入
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-gray-500">
          没有匹配「{query}」的题目。
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lift"
            >
              <button
                type="button"
                onClick={() => setImage(item)}
                className="relative block h-36 w-full overflow-hidden bg-gradient-to-br from-brand-50 via-white to-amber-50"
              >
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.image}
                    alt={item.question}
                    className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-[1.02]"
                  />
                ) : (
                  <span className="flex h-full items-center justify-center text-brand-200">
                    <ImageIcon className="h-8 w-8" />
                  </span>
                )}
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-brand-600/90 px-2 py-0.5 text-[8px] font-bold text-white backdrop-blur">
                  <Star className="h-2.5 w-2.5" />
                  典型题
                </span>
                <span className="absolute bottom-2 right-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-gray-900/65 px-2 py-1 text-[8px] text-white backdrop-blur">
                    <ZoomIn className="h-2.5 w-2.5" />
                    查看原图
                  </span>
                </span>
              </button>

              <div className="flex flex-1 flex-col p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[8px] font-semibold text-brand-700">
                    {item.knowledgePoint || "典型题"}
                  </span>
                  <span className="text-[8px] text-gray-400">
                    {formatDate(item.createdAt)}
                  </span>
                </div>
                <p className="mt-2 line-clamp-3 text-[11px] font-semibold leading-relaxed text-gray-800">
                  <InlineMarkdown content={item.question} />
                </p>
                <p className="mt-1.5 line-clamp-2 text-[9px] leading-relaxed text-gray-500">
                  {item.answer ? (
                    <>
                      答案：
                      <InlineMarkdown content={item.answer} />
                    </>
                  ) : (
                    <span className="text-gray-400">答案待生成</span>
                  )}
                </p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => openAnswer(item)}
                    disabled={generatingId === item.id}
                    className="inline-flex items-center gap-1 text-[9px] font-semibold text-brand-700 hover:underline disabled:cursor-wait disabled:opacity-60"
                  >
                    {generatingId === item.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {item.answer
                      ? "放大解析"
                      : generatingId === item.id
                        ? "生成中…"
                        : "AI 生成答案"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="rounded-md p-1 text-gray-300 transition hover:bg-rose-50 hover:text-rose-600"
                    aria-label="删除典型题"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ImageLightbox
        open={Boolean(image)}
        onClose={() => setImage(null)}
        src={image?.image ?? ""}
        alt={image?.question ?? "典型题原图"}
        caption={image?.knowledgePoint}
      />

      <TextLightbox
        open={Boolean(answer)}
        onClose={() => setAnswer(null)}
        title={answer?.knowledgePoint || "典型题解析"}
        subtitle="完整题目与标准答案"
        markdown={
          answer
            ? `### 题目\n\n${answer.question}\n\n### 标准答案\n\n${answer.answer}\n\n### 解析\n\n${answer.explanation || "暂无额外解析。"}`
            : ""
        }
      />
    </div>
  );
}
