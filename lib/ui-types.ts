import type { ToastKind } from "@/components/Toast";

export type Notify = (
  kind: ToastKind,
  title: string,
  description?: string,
) => void;
