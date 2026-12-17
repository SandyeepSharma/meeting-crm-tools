// Small controls used across the meeting screens. Primary buttons are ink on paper (PRD 8.1).
import { Lock } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { PipelineRail } from "../shared/PipelineRail";
import type { MeetingListItem } from "../types";
import { STATUS_LABELS, effectiveStatus } from "./meetingUtils";

export const Btn = ({
  variant = "ghost",
  size = "md",
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "quiet" | "danger";
  size?: "sm" | "md";
  children: ReactNode;
}) => (
  <button
    type="button"
    className={cn(
      "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors disabled:cursor-default disabled:opacity-50 [&_svg]:size-3.5",
      size === "md" ? "h-9 px-3 text-[13px] max-md:h-11" : "h-7 px-2 text-[12px] max-md:h-9",
      variant === "primary" && "bg-ink text-page hover:bg-ink/85",
      variant === "ghost" &&
        "border border-border bg-surface text-ink hover:bg-hover",
      variant === "quiet" && "text-ink-2 hover:bg-hover hover:text-ink",
      variant === "danger" &&
        "border border-border bg-surface text-brand-red hover:bg-brand-red-soft",
      className,
    )}
    {...rest}
  >
    {children}
  </button>
);

export const NativeSelect = ({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) => (
  <select
    className={cn(
      "h-8 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/30 max-md:h-11 max-md:text-[16px]",
      className,
    )}
    {...rest}
  >
    {children}
  </select>
);

export const Chip = ({
  children,
  className,
  tone = "grey",
}: {
  children: ReactNode;
  className?: string;
  tone?: "grey" | "red" | "good" | "warn" | "accent" | "promise" | "outline";
}) => (
  <span
    className={cn(
      "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold",
      tone === "grey" && "bg-hover text-ink-2",
      tone === "red" && "bg-brand-red-soft text-brand-red",
      tone === "good" && "bg-good-soft text-good",
      tone === "warn" && "bg-warn-soft text-warn",
      tone === "accent" && "bg-hover text-accent-ink",
      tone === "promise" && "bg-hover text-promise",
      tone === "outline" && "border border-border text-ink-2",
      className,
    )}
  >
    {children}
  </span>
);

export const MeetingStatusCell = ({ m }: { m: MeetingListItem }) => {
  const st = effectiveStatus(m);
  if (st === "processing")
    return (
      <div className="flex w-28 flex-col gap-1">
        <span className="text-[11.5px] text-ink-2">Processing</span>
        <PipelineRail steps={m.pipeline_steps} compact />
      </div>
    );
  return (
    <Chip
      tone={
        st === "failed"
          ? "red"
          : st === "ready"
            ? "grey"
            : st === "scheduled"
              ? "accent"
              : "outline"
      }
    >
      {st === "private" && <Lock className="size-2.5" />}
      {STATUS_LABELS[st]}
    </Chip>
  );
};

export const Panel = ({
  title,
  right,
  children,
  className,
}: {
  title?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={cn("flex flex-col gap-3", className)}>
    {title && (
      <div className="flex items-center justify-between gap-2">
        <h2 className="section-title text-ink">{title}</h2>
        {right}
      </div>
    )}
    {children}
  </section>
);
