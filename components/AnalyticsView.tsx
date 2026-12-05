"use client";

import { useMemo, useState } from "react";
import {
  Award,
  BookOpenCheck,
  CheckCircle2,
  Compass,
  Download,
  Lightbulb,
  Loader2,
  Quote,
  Sparkles,
  Target,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { Markdown } from "@/components/Markdown";
import {
  aiHeaders,
  cn,
  downloadFile,
  formatDate,
  readApiError,
} from "@/lib/client-utils";
import { CLOUDBASE_MODE, reportWithCloudBase } from "@/lib/cloudbase";
import type {
  ApiSettings,
  ExampleBankItem,
  MistakeRecord,
  StudyReport,
} from "@/lib/types";
import type { Notify } from "@/lib/ui-types";

const DIMENSION_COLORS = ["#10B981", "#3B82F6", "#F59E0B", "#8B5CF6", "#EC4899"];

function scoreColor(score: number) {
  if (score >= 80) return "bg-brand-500";
  if (score >= 65) return "bg-blue-500";
  if (score >= 50) return "bg-amber-500";
  return "bg-rose-500";
}

function scoreLabel(score: number) {
  if (score >= 85) return "优势";
  if (score >= 70) return "稳定";
  if (score >= 55) return "待加强";
  return "重点补齐";
}

function TrendChart({
  weeks,
}: {
  weeks: { label: string; mistakes: number; corrected: number }[];
}) {
  if (weeks.length === 0) {
    return (
      <div className="flex h-[280px] items-center justify-center text-xs text-gray-400">
        还没有错题数据，录入错题后这里会显示趋势。
      </div>
    );
  }
  const width = 760;
  const height = 280;
  const left = 34;
  const top = 24;
  const bottom = 42;
  const right = 16;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const maxValue = Math.max(4, ...weeks.map((week) => week.mistakes));
  const groupWidth = chartWidth / weeks.length;
  const barWidth = 18;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label="近八周错题与订正趋势图"
    >
      {[0, 3, 6, 9].map((value) => {
        const y = top + chartHeight - (value / maxValue) * chartHeight;
        return (
          <g key={value}>
            <line
              x1={left}
              y1={y}
              x2={width - right}
              y2={y}
              stroke="#EEF1F0"
              strokeWidth="1"
            />
            <text
              x={left - 9}
              y={y + 3}
              textAnchor="end"
              fontSize="9"
              fill="#9CA3AF"
            >
              {value}
            </text>
          </g>
        );
      })}

      {weeks.map((week, index) => {
        const center = left + groupWidth * index + groupWidth / 2;
        const mistakeHeight = (week.mistakes / maxValue) * chartHeight;
        const correctedHeight = (week.corrected / maxValue) * chartHeight;
        return (
          <g key={week.label}>
            <rect
              x={center - barWidth - 2}
              y={top + chartHeight - mistakeHeight}
              width={barWidth}
              height={mistakeHeight}
              rx="4"
              fill="#F59E0B"
              opacity="0.9"
            >
              <title>
                {week.label}：错题 {week.mistakes} 道
              </title>
            </rect>
            <rect
              x={center + 2}
              y={top + chartHeight - correctedHeight}
              width={barWidth}
              height={correctedHeight}
              rx="4"
              fill="#10B981"
              opacity="0.9"
            >
              <title>
                {week.label}：订正 {week.corrected} 道
              </title>
            </rect>
            <text
              x={center}
              y={height - 18}
              textAnchor="middle"
              fontSize="8.5"
              fill="#9CA3AF"
            >
              {week.label.replace("第 ", "").replace(" 周", "周")}
            </text>
          </g>
        );
      })}
      <line
        x1={left}
        y1={top + chartHeight}
        x2={width - right}
        y2={top + chartHeight}
        stroke="#E5E7EB"
      />
    </svg>
  );
}

function RadarChart({ report }: { report: StudyReport }) {
  const centerX = 210;
  const centerY = 185;
  const radius = 118;
  const count = report.dimensions.length;
  const angleFor = (index: number) =>
    (Math.PI * 2 * index) / Math.max(1, count) - Math.PI / 2;
  const point = (index: number, value: number) => ({
    x: centerX + Math.cos(angleFor(index)) * radius * value,
    y: centerY + Math.sin(angleFor(index)) * radius * value,
  });
  const polygon = (values: number[]) =>
    values.map((value, index) => {
      const p = point(index, value);
      return `${p.x},${p.y}`;
    }).join(" ");
  const dataPoints = report.dimensions.map((dimension) =>
    Math.max(0.04, Math.min(1, dimension.score / 100)),
  );

  return (
    <svg
      viewBox="0 0 420 370"
      className="h-auto w-full"
      role="img"
      aria-label="能力维度雷达图"
    >
      {[0.25, 0.5, 0.75, 1].map((level) => (
        <polygon
          key={level}
          points={polygon(Array.from({ length: count }, () => level))}
          fill={level === 1 ? "#F9FAFB" : "none"}
          stroke="#E5E7EB"
          strokeWidth="1"
        />
      ))}
      {report.dimensions.map((_, index) => {
        const p = point(index, 1);
        return (
          <line
            key={index}
            x1={centerX}
            y1={centerY}
            x2={p.x}
            y2={p.y}
            stroke="#E5E7EB"
          />
        );
      })}
      <polygon
        points={polygon(dataPoints)}
        fill="rgba(16,185,129,0.17)"
        stroke="#10B981"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {dataPoints.map((value, index) => {
        const p = point(index, value);
        return (
          <circle
            key={index}
            cx={p.x}
            cy={p.y}
            r="3.5"
            fill="#fff"
            stroke={DIMENSION_COLORS[index % DIMENSION_COLORS.length]}
            strokeWidth="2.4"
          />
        );
      })}
      {report.dimensions.map((dimension, index) => {
        const angle = angleFor(index);
        const x = centerX + Math.cos(angle) * (radius + 38);
        const y = centerY + Math.sin(angle) * (radius + 38);
        const anchor =
          Math.abs(Math.cos(angle)) < 0.25
            ? "middle"
            : Math.cos(angle) > 0
              ? "start"
              : "end";
        return (
          <g key={dimension.key}>
            <text x={x} y={y - 3} textAnchor={anchor} fontSize="10.5" fontWeight="600" fill="#4B5563">
              {dimension.name}
            </text>
            <text
              x={x}
              y={y + 11}
              textAnchor={anchor}
              fontSize="9.5"
              fontWeight="700"
              fill={DIMENSION_COLORS[index % DIMENSION_COLORS.length]}
            >
              {dimension.score}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function AnalyticsView({
  mistakes,
  report,
  onReportChange,
  settings,
  exampleBank,
  onOpenSettings,
  notify,
  knowledgeCount,
  onGoMistakes,
}: {
  mistakes: MistakeRecord[];
  report: StudyReport | null;
  onReportChange: (report: StudyReport) => void;
  settings: ApiSettings;
  exampleBank: ExampleBankItem[];
  onOpenSettings: () => void;
  notify: Notify;
  knowledgeCount: number;
  onGoMistakes: () => void;
}) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [usedDemo, setUsedDemo] = useState(false);

  const stats = useMemo(() => {
    if (mistakes.length === 0) {
      return {
        total: 0,
        realTotal: 0,
        top: "—",
        ratio: 0,
        examples: exampleBank.length,
      };
    }
    const counts = new Map<string, number>();
    for (const item of mistakes) {
      const key = item.diagnosis?.errorType || "未分类";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return {
      total: mistakes.length,
      realTotal: mistakes.length,
      top: sorted[0]?.[0] ?? "—",
      ratio: 0,
      examples: exampleBank.length,
    };
  }, [mistakes, exampleBank.length]);

  const trendWeeks = useMemo(() => {
    if (mistakes.length === 0) return [];
    const now = Date.now();
    const weeks = Array.from({ length: 8 }, (_, index) => {
      const start = now - (7 - index) * 7 * 24 * 60 * 60 * 1000;
      return {
        label: `第 ${index + 1} 周`,
        mistakes: 0,
        corrected: 0,
        start,
        end: start + 7 * 24 * 60 * 60 * 1000,
      };
    });
    for (const item of mistakes) {
      const time = new Date(item.createdAt).getTime();
      const week = weeks.find((entry) => time >= entry.start && time < entry.end);
      if (week) week.mistakes += 1;
    }
    return weeks;
  }, [mistakes]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of mistakes) {
      const key = item.diagnosis?.errorType || "未分类";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const colors = ["#F59E0B", "#8B5CF6", "#3B82F6", "#F43F5E", "#06B6D4"];
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], index) => ({
        name,
        value,
        color: colors[index % colors.length],
      }));
  }, [mistakes]);

  const generate = async () => {
    if (!CLOUDBASE_MODE && !settings.apiKey) {
      notify("warning", "需要先配置 API Key", "生成报告会调用文本模型。");
      onOpenSettings();
      return;
    }
    if (mistakes.length === 0) {
      notify(
        "warning",
        "还没有错题",
        "先录入几道错题，AI 才能基于真实数据生成分析报告。",
      );
      return;
    }
    const useDemo = false;
    const source = mistakes;

    setGenerating(true);
    setError("");
    setUsedDemo(useDemo);
    try {
      let reportData: StudyReport;
      if (CLOUDBASE_MODE) {
        reportData = await reportWithCloudBase({
          mistakes: source.map((item) => ({
            question: item.question,
            standardAnswer: item.standardAnswer,
            diagnosis: item.diagnosis,
          })),
          knowledgeCount,
        });
      } else {
        const response = await fetch("/api/report", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...aiHeaders(settings),
          },
          body: JSON.stringify({
            mistakes: source.map((item) => ({
              question: item.question,
              standardAnswer: item.standardAnswer,
              diagnosis: item.diagnosis,
            })),
            knowledgeCount,
          }),
        });
        if (!response.ok) throw new Error(await readApiError(response));
        const payload = (await response.json()) as { data: StudyReport };
        reportData = payload.data;
      }
      onReportChange(reportData);
      notify(
        "success",
        "AI 个性分析报告已生成",
        "报告基于你的真实错题记录。",
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "生成报告失败，请重试。";
      setError(message);
      notify("error", "生成报告失败", message);
    } finally {
      setGenerating(false);
    }
  };

  const exportReport = () => {
    if (!report) return;
    const content = [
      "# 知序 · AI 个性分析报告",
      "",
      `生成时间：${new Date(report.createdAt).toLocaleString("zh-CN")}`,
      "",
      "## 长文分析",
      report.longReport || report.summary,
      "",
      "## 能力维度",
      ...report.dimensions.map(
        (item) =>
          `- **${item.name}**：${item.score}/100（${scoreLabel(
            item.score,
          )}）— ${item.comment}`,
      ),
      "",
      "## 重复模式",
      ...report.patterns.map((item) => `- ${item}`),
      "",
      "## 改进建议",
      ...report.suggestions.map((item) => `- ${item}`),
      "",
      "## 行动方案",
      ...report.plan.map((item) => `### ${item.title}\n${item.detail}`),
      "",
      report.encouragement,
    ].join("\n");
    downloadFile(
      content,
      `知序AI个性分析-${report.createdAt.slice(0, 10)}.md`,
    );
    notify("success", "报告已导出");
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-10 pt-5 sm:px-5 lg:px-6">
      <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-700">
            <span className="h-px w-6 bg-brand-500" />
            Learning Insights
          </p>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-gray-900 sm:text-[28px]">
            看见错误背后的模式。
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
            趋势和分类都来自你的真实错题。录入错题后，AI 会结合错题与知识树生成一份长文个性分析。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report && (
            <button
              type="button"
              onClick={exportReport}
              className="btn-secondary text-[10px]"
            >
              <Download className="h-3.5 w-3.5" />
              导出报告
            </button>
          )}
          <button
            type="button"
            onClick={() => void generate()}
            disabled={generating}
            className="btn-primary text-[10px]"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {report ? "重新生成报告" : "生成 AI 个性分析报告"}
          </button>
        </div>
      </div>

      {stats.realTotal > 0 && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-[9px] text-brand-800">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          趋势图与错误分类基于你的真实错题数据。
          <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[8px] font-semibold text-brand-700">
            已接入 {stats.realTotal} 道错题
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "错题总数",
            value: stats.total,
            suffix: "道",
            icon: BookOpenCheck,
            color: "text-brand-600 bg-brand-50",
          },
          {
            label: "最高频问题",
            value: stats.top,
            suffix: "",
            icon: Target,
            color: "text-rose-600 bg-rose-50",
          },
          {
            label: "订正完成率",
            value: stats.ratio,
            suffix: "%",
            icon: TrendingUp,
            color: "text-blue-600 bg-blue-50",
          },
          {
            label: "例题库",
            value: stats.examples,
            suffix: "题",
            icon: Award,
            color: "text-violet-600 bg-violet-50",
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="card p-4">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-medium text-gray-400">
                  {card.label}
                </p>
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-lg",
                    card.color,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-2 truncate text-xl font-bold tracking-tight text-gray-900">
                {card.value}
                {card.suffix && (
                  <span className="ml-1 text-[10px] font-medium text-gray-400">
                    {card.suffix}
                  </span>
                )}
              </p>
            </div>
          );
        })}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,0.55fr)]">
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h2 className="section-title">近 8 周错题趋势</h2>
              <p className="mt-0.5 text-[10px] text-gray-400">
                错题数量 vs 完成订正数量
              </p>
            </div>
            <div className="flex items-center gap-3 text-[9px] text-gray-500">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-amber-500" />
                错题
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-brand-500" />
                订正
              </span>
            </div>
          </div>
          <TrendChart weeks={trendWeeks} />
        </section>

        <section className="card p-4">
          <h2 className="section-title">错误类型分布</h2>
          <p className="mt-0.5 text-[10px] text-gray-400">
            {categories[0]
              ? `最高频：${categories[0].name}`
              : "还没有错题数据"}
          </p>
          {categories.length === 0 ? (
            <p className="mt-8 text-center text-[10px] text-gray-400">
              录入错题后，这里会显示错误类型分布。
            </p>
          ) : (
            <>
              <div className="mt-4 space-y-3">
                {categories.map((category) => {
                  const max = categories[0].value;
                  return (
                    <div key={category.name}>
                      <div className="mb-1 flex items-center justify-between text-[10px]">
                        <span className="font-medium text-gray-600">
                          {category.name}
                        </span>
                        <span className="font-mono font-semibold text-gray-800">
                          {category.value}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(6, (category.value / max) * 100)}%`,
                            backgroundColor: category.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 rounded-xl bg-gray-50 p-3 text-[9px] leading-relaxed text-gray-500">
                高频问题集中在「{categories[0].name}」，个性化报告会进一步分析题型掌握。
              </div>
            </>
          )}
        </section>
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[10px] leading-relaxed text-rose-700">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
          <button
            type="button"
            onClick={() => void generate()}
            className="ml-auto font-semibold underline underline-offset-2"
          >
            重试
          </button>
        </div>
      )}

      {!report ? (
        <section className="card relative mt-3 overflow-hidden p-8 text-center">
          <div className="grid-paper pointer-events-none absolute inset-0 opacity-35 [mask-image:radial-gradient(circle_at_center,black,transparent_70%)]" />
          <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-teal-700 text-white shadow-lift">
            <Sparkles className="h-7 w-7" />
          </div>
          <h2 className="relative mt-4 text-xl font-bold text-gray-900">
            生成 AI 个性分析报告
          </h2>
          <p className="relative mx-auto mt-1.5 max-w-lg text-[11px] leading-relaxed text-gray-500">
            AI 会从计算粗心、概念不清、题型掌握、步骤规范、迁移应用五个维度，写出你的优缺点长文分析与可执行计划。
          </p>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={generating}
            className="btn-primary relative mt-5 px-8 py-3.5 text-sm shadow-lift"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                AI 正在写分析报告…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                生成 AI 个性分析报告
              </>
            )}
          </button>
          {mistakes.length === 0 && (
            <p className="relative mt-2 text-[9px] text-gray-400">
              先录入错题后再生成报告
            </p>
          )}
        </section>
      ) : (
        <div className="mt-3 space-y-3">
          {usedDemo && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[9px] text-amber-800">
              本次报告基于演示错题生成，仅用于展示 AI 长文分析效果。录入真实错题后可重新生成。
            </div>
          )}

          <div className="card relative overflow-hidden p-5">
            <div className="absolute right-0 top-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-brand-100/50 blur-3xl" />
            <div className="relative flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-lift">
                <Quote className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-gray-900">AI 长文分析</h2>
                  <span className="chip-green">
                    <CheckCircle2 className="h-3 w-3" />
                    个性报告
                  </span>
                  <span className="text-[9px] text-gray-400">
                    生成于 {formatDate(report.createdAt)}
                  </span>
                </div>
                <Markdown
                  content={
                    report.longReport ||
                    `${report.summary}\n\n${report.patterns
                      .map((item) => `- ${item}`)
                      .join("\n")}`
                  }
                  className="mt-2 text-[11px]"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <section className="card p-4">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="section-title">能力雷达</h2>
                <span className="chip-green">
                  <TrendingUp className="h-3 w-3" />
                  五维画像
                </span>
              </div>
              <RadarChart report={report} />
            </section>
            <section className="card p-4">
              <h2 className="section-title">维度拆解</h2>
              <div className="mt-3 space-y-3.5">
                {report.dimensions.map((dimension, index) => (
                  <div key={dimension.key}>
                    <div className="mb-1 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              DIMENSION_COLORS[index % DIMENSION_COLORS.length],
                          }}
                        />
                        <span className="text-[10px] font-semibold text-gray-700">
                          {dimension.name}
                        </span>
                        <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[8px] text-gray-500">
                          {scoreLabel(dimension.score)}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-bold text-gray-900">
                        {dimension.score}
                        <span className="text-[8px] font-normal text-gray-400">
                          /100
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-700",
                          scoreColor(dimension.score),
                        )}
                        style={{ width: `${Math.max(2, dimension.score)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[9px] leading-relaxed text-gray-500">
                      {dimension.comment}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="card p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
                <Lightbulb className="h-4 w-4 text-amber-500" />
                重复模式
              </h2>
              <ul className="mt-3 space-y-2">
                {report.patterns.map((item, index) => (
                  <li
                    key={index}
                    className="flex gap-2 rounded-lg bg-gray-50 px-3 py-2 text-[10px] leading-relaxed text-gray-600"
                  >
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                    {item}
                  </li>
                ))}
              </ul>
            </section>
            <section className="card p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
                <Compass className="h-4 w-4 text-blue-500" />
                改进建议
              </h2>
              <ul className="mt-3 space-y-2">
                {report.suggestions.map((item, index) => (
                  <li
                    key={index}
                    className="flex gap-2 text-[10px] leading-relaxed text-gray-600"
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[8px] font-bold text-blue-700">
                      {index + 1}
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {report.plan.length > 0 && (
            <section className="card p-4">
              <h2 className="text-sm font-bold text-gray-900">下一步行动方案</h2>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {report.plan.map((item, index) => (
                  <div
                    key={index}
                    className="rounded-xl border border-brand-100 bg-brand-50/40 p-3"
                  >
                    <p className="flex items-center gap-1.5 text-[10px] font-bold text-brand-900">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[8px] text-white">
                        {index + 1}
                      </span>
                      {item.title}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-gray-600">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {report.encouragement && (
            <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-gray-900 via-gray-800 to-brand-900 p-5 text-white shadow-lift">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" />
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-white/50">
                    A note for you
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/90">
                    {report.encouragement}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {mistakes.length === 0 && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-[10px] text-gray-500">
            想要真实报告？先到错题本完成一次 AI 诊断。
          </p>
          <button
            type="button"
            onClick={onGoMistakes}
            className="text-[10px] font-semibold text-brand-700 hover:underline"
          >
            去录入错题
          </button>
        </div>
      )}
    </div>
  );
}
