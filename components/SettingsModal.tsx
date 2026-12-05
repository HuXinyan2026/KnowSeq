"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  Route,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { aiHeaders, cn } from "@/lib/client-utils";
import { CLOUDBASE_MODE, pingCloudBase } from "@/lib/cloudbase";
import type { ApiSettings } from "@/lib/types";

const PRESETS = [
  {
    id: "qwen",
    label: "通义千问",
    hint: "阿里云百炼 · 默认",
    values: {
      baseUrl:
        "https://ws-ug0f2h787944rrbw.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
      textModel: "qwen3.7-plus",
      visionModel: "qwen3-vl-plus",
    },
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    hint: "文本解析，性价比高",
    values: {
      baseUrl: "https://api.deepseek.com/v1",
      textModel: "deepseek-chat",
      visionModel: "",
    },
  },
  {
    id: "openai",
    label: "OpenAI",
    hint: "文本 + 视觉",
    values: {
      baseUrl: "https://api.openai.com/v1",
      textModel: "gpt-4o-mini",
      visionModel: "gpt-4o-mini",
    },
  },
];

interface TestResult {
  ok: boolean;
  message: string;
}

export function SettingsModal({
  open,
  onClose,
  settings,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  settings: ApiSettings;
  onSave: (settings: ApiSettings) => void;
}) {
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setShowKey(false);
      setTesting(false);
      setTestResult(null);
      setError("");
    }
  }, [open, settings]);

  const update = (patch: Partial<ApiSettings>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setTestResult(null);
    setError("");
  };

  const handleTest = async () => {
    if (CLOUDBASE_MODE) {
      setTesting(true);
      setTestResult(null);
      try {
        const data = await pingCloudBase();
        setTestResult({
          ok: true,
          message: `CloudBase 连接成功，响应 ${data.latency ?? "-"} ms（${
            data.model || "deepseek"
          }）`,
        });
      } catch (caught) {
        setTestResult({
          ok: false,
          message:
            caught instanceof Error ? caught.message : "CloudBase 连接失败",
        });
      } finally {
        setTesting(false);
      }
      return;
    }
    if (!draft.apiKey.trim()) {
      setTestResult({ ok: false, message: "请先填写 API Key" });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const response = await fetch("/api/ping", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...aiHeaders(draft),
        },
        body: JSON.stringify({ model: draft.textModel }),
      });
      const data = (await response.json()) as {
        error?: string;
        latency?: number;
      };
      if (!response.ok) {
        throw new Error(data.error || "连接失败");
      }
      setTestResult({
        ok: true,
        message: `连接成功，响应 ${data.latency ?? "-"} ms`,
      });
    } catch (caught) {
      setTestResult({
        ok: false,
        message: caught instanceof Error ? caught.message : "连接失败",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    if (!draft.apiKey.trim()) {
      setError("API Key 不能为空；如果暂时没有，可以先关闭窗口。");
      return;
    }
    if (!/^https?:\/\//i.test(draft.baseUrl.trim())) {
      setError("API Base URL 需要以 http:// 或 https:// 开头。");
      return;
    }
    if (!draft.textModel.trim()) {
      setError("请填写文本模型名称。");
      return;
    }
    if (draft.proxyUrl.trim() && !/^https?:\/\//i.test(draft.proxyUrl.trim())) {
      setError("代理地址需以 http:// 或 https:// 开头；没有代理请留空。");
      return;
    }
    onSave({
      apiKey: draft.apiKey.trim(),
      baseUrl: draft.baseUrl.trim().replace(/\/+$/, ""),
      textModel: draft.textModel.trim(),
      visionModel: draft.visionModel.trim(),
      proxyUrl: draft.proxyUrl.trim().replace(/\/+$/, ""),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="连接你的 AI 模型"
      description="兼容 OpenAI 格式的接口均可。Key 只保存在当前浏览器，不会写进服务器。"
      className="max-w-2xl"
    >
      <div className="scrollbar-thin max-h-[72vh] overflow-y-auto px-6 py-5">
        <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {PRESETS.map((preset) => {
            const active =
              draft.baseUrl === preset.values.baseUrl &&
              draft.textModel === preset.values.textModel &&
              draft.visionModel === preset.values.visionModel;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => update(preset.values)}
                className={cn(
                  "rounded-xl border p-3 text-left transition",
                  active
                    ? "border-brand-300 bg-brand-50 ring-2 ring-brand-100"
                    : "border-gray-200 bg-white hover:border-brand-200 hover:bg-gray-50",
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-900">
                  {preset.label}
                  {active && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-brand-600" />
                  )}
                </span>
                <span className="mt-1 block text-[11px] leading-snug text-gray-500">
                  {preset.hint}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="api-key">
              API Key <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                id="api-key"
                type={showKey ? "text" : "password"}
                value={draft.apiKey}
                onChange={(event) => update({ apiKey: event.target.value })}
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
                className="input pl-9 pr-10 font-mono text-[13px]"
              />
              <button
                type="button"
                onClick={() => setShowKey((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-gray-400 hover:bg-gray-100"
                aria-label={showKey ? "隐藏 Key" : "显示 Key"}
              >
                {showKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="base-url">
              API Base URL
            </label>
            <input
              id="base-url"
              value={draft.baseUrl}
              onChange={(event) => update({ baseUrl: event.target.value })}
              placeholder="https://ws-ug0f2h787944rrbw.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
              spellCheck={false}
              className="input font-mono text-[12px]"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
              填到 /v1 即可，系统会自动拼接 /chat/completions。
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-600">
              请填入你阿里云百炼的专属地址。
            </p>
          </div>

          <div>
            <label className="label" htmlFor="proxy-url">
              本地代理（可选）
            </label>
            <div className="relative">
              <Route className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                id="proxy-url"
                value={draft.proxyUrl}
                onChange={(event) => update({ proxyUrl: event.target.value })}
                placeholder="没有代理就留空"
                spellCheck={false}
                className="input pl-9 font-mono text-[12px]"
              />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
              默认留空。只有访问 OpenAI 等需要代理的接口时才填写；留空时读取服务器
              HTTPS_PROXY / HTTP_PROXY 环境变量。
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="text-model">
                文本模型 <span className="text-rose-500">*</span>
              </label>
              <input
                id="text-model"
                value={draft.textModel}
                onChange={(event) => update({ textModel: event.target.value })}
                placeholder="qwen3.7-plus"
                spellCheck={false}
                className="input font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="label" htmlFor="vision-model">
                视觉模型（可选）
              </label>
              <input
                id="vision-model"
                value={draft.visionModel}
                onChange={(event) =>
                  update({ visionModel: event.target.value })
                }
                placeholder="qwen3-vl-plus"
                spellCheck={false}
                className="input font-mono text-[12px]"
              />
            </div>
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3.5">
            <div className="flex gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <p className="text-[11px] leading-relaxed text-blue-800">
                图片知识提取会优先使用浏览器 OCR，不消耗视觉模型额度。
                <strong>扫描版 PDF、错题拍照诊断必须填写视觉模型</strong>
                （如 qwen3-vl-plus、gpt-4o-mini）。DeepSeek 文本接口暂不支持图片，视觉模型可留空。
              </p>
            </div>
          </div>

          {testResult && (
            <div
              className={cn(
                "flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed",
                testResult.ok
                  ? "border-brand-200 bg-brand-50 text-brand-800"
                  : "border-rose-200 bg-rose-50 text-rose-700",
              )}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              {testResult.message}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-gray-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            浏览器 localStorage 保存 · 请求时经本地服务端转发给模型商
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/70 px-6 py-4">
        <button
          type="button"
          onClick={handleTest}
          disabled={testing}
          className="btn-secondary text-xs"
        >
          {testing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <PlugZap className="h-4 w-4" />
          )}
          {testing ? "测试中…" : "测试连接"}
        </button>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className="btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="btn-primary px-5 text-xs"
          >
            保存设置
          </button>
        </div>
      </div>
    </Modal>
  );
}
