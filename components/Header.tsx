"use client";

import {
  BarChart3,
  BookMarked,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Network,
  Presentation,
  Settings2,
  SquarePen,
} from "lucide-react";
import { cn } from "@/lib/client-utils";
import type { ViewKey } from "@/lib/types";

const NAV_ITEMS: {
  key: ViewKey;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { key: "workspace", label: "工作台", icon: LayoutDashboard },
  { key: "knowledge", label: "知识树", icon: Network },
  { key: "mistakes", label: "错题本", icon: SquarePen },
  { key: "homework", label: "作业录入", icon: ClipboardCheck },
  { key: "courseware", label: "课件录入", icon: Presentation },
  { key: "typical", label: "典型题库", icon: BookMarked },
  { key: "analytics", label: "学情分析", icon: BarChart3 },
];

export function Header({
  active,
  onChange,
  configured,
  onOpenSettings,
  onOpenSidebar,
  contextLabel,
}: {
  active: ViewKey;
  onChange: (view: ViewKey) => void;
  configured: boolean;
  onOpenSettings: () => void;
  onOpenSidebar: () => void;
  contextLabel?: string;
}) {
  return (
    <header className="no-print sticky top-0 z-40 border-b border-gray-200/70 bg-white/85 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-2 px-3 sm:px-5 lg:px-6">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="icon-btn h-9 w-9 shrink-0 lg:hidden"
          aria-label="打开科目与图谱侧边栏"
        >
          <Menu className="h-[18px] w-[18px]" />
        </button>

        <nav
          className="no-scrollbar flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto rounded-2xl bg-gray-100/80 p-1 sm:gap-1"
          aria-label="主导航"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const selected = active === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onChange(item.key)}
                aria-label={item.label}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-xl px-2 py-2 text-[12px] font-medium transition-all sm:px-2.5 lg:gap-2 lg:px-3.5",
                  selected
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-800",
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4",
                    selected ? "text-brand-600" : "text-gray-400",
                  )}
                />
                <span className={selected ? "inline" : "hidden lg:inline"}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          {contextLabel && (
            <span className="hidden max-w-[220px] items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[10px] font-medium text-gray-500 2xl:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              <span className="truncate">{contextLabel}</span>
            </span>
          )}
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium 2xl:inline-flex",
              configured
                ? "border-brand-200 bg-brand-50 text-brand-700"
                : "border-amber-200 bg-amber-50 text-amber-700",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                configured ? "bg-brand-500" : "bg-amber-500",
              )}
            />
            {configured ? "API 已配置" : "未配置 API"}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary gap-2 px-2.5 py-2 text-xs xl:px-3.5"
            aria-label="设置 API Key"
          >
            <Settings2 className="h-4 w-4 text-gray-500" />
            <span className="hidden xl:inline">设置 API Key</span>
            <span className="xl:hidden">设置</span>
          </button>
        </div>
      </div>
    </header>
  );
}
