"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { cn } from "@/lib/client-utils";

function useLightbox(open: boolean, onClose: () => void) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  return mounted;
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/80 backdrop-blur transition hover:bg-white/20 hover:text-white"
      aria-label="关闭全屏查看"
    >
      <X className="h-5 w-5" />
    </button>
  );
}

export function ImageLightbox({
  open,
  onClose,
  src,
  alt,
  caption,
}: {
  open: boolean;
  onClose: () => void;
  src: string;
  alt: string;
  caption?: string;
}) {
  const mounted = useLightbox(open, onClose);
  if (!mounted || !open || !src) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <CloseButton onClose={onClose} />
      <div
        className="flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8"
        onClick={(event) => {
          if (event.currentTarget === event.target) onClose();
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          onClick={(event) => event.stopPropagation()}
          className="max-h-[88vh] max-w-[95vw] rounded-lg object-contain shadow-2xl"
        />
      </div>
      {caption && (
        <p className="shrink-0 pb-4 text-center text-[11px] text-white/50">
          {caption}
        </p>
      )}
    </div>,
    document.body,
  );
}

export function TextLightbox({
  open,
  onClose,
  title,
  subtitle,
  markdown,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  markdown?: string;
  children?: ReactNode;
}) {
  const mounted = useLightbox(open, onClose);
  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-4xl animate-fade-up flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-gray-100 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-brand-700">
              <ZoomIn className="h-3.5 w-3.5" />
              放大阅读
            </p>
            <h2 className="mt-1 truncate text-lg font-bold tracking-tight text-gray-900">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[11px] text-gray-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 transition hover:bg-gray-200 hover:text-gray-900"
            aria-label="关闭放大阅读"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
          {markdown ? (
            <Markdown content={markdown} className="!text-[18px] leading-9" />
          ) : (
            children
          )}
        </div>
        <div className="flex shrink-0 justify-end border-t border-gray-100 bg-gray-50/70 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary text-xs"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ZoomHint({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "pointer-events-none inline-flex items-center gap-1 rounded-full bg-gray-900/65 px-2 py-1 text-[9px] text-white backdrop-blur",
        className,
      )}
    >
      <ZoomIn className="h-2.5 w-2.5" />
      点击放大
    </span>
  );
}
