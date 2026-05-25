import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "default" | "success" | "warning" | "danger" | "accent";

const TONES: Record<Tone, string> = {
  default: "border-border text-text-muted",
  success: "border-success/40 text-success",
  warning: "border-warning/40 text-warning",
  danger: "border-danger/40 text-danger",
  accent: "border-accent/40 text-accent"
};

export function Badge({
  children,
  tone = "default",
  className
}: {
  children: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border bg-surface-2",
        TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function statusTone(status: string | null | undefined): Tone {
  switch (status) {
    case "active":
    case "completed":
    case "resolved":
      return "success";
    case "expired":
    case "failed":
    case "escalated":
    case "disputed":
      return "danger";
    case "pending":
    case "processing":
    case "retrying":
    case "suspended":
    case "open":
    case "assigned":
    case "in_progress":
      return "warning";
    default:
      return "default";
  }
}
