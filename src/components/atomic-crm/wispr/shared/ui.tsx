// Small shared pieces of the Wispr CRM design language (PRD 8). Calm grey UI, colour only
// when it means something, always paired with a word or an icon.
import {
  Calendar,
  Flag,
  Mail,
  PenLine,
  Quote,
  Signal,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Video,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { dueLabel, daysLate, formatSeconds } from "./dates";

export const PageHeader = ({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) => (
  <div
    className={cn(
      "mb-6 flex flex-wrap items-end justify-between gap-3",
      className,
    )}
  >
    <div className="min-w-0">
      <h1 className="page-title text-ink">{title}</h1>
      {subtitle && <div className="mt-1 text-[13px] text-ink-3">{subtitle}</div>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const SectionLabel = ({
  children,
  right,
  className,
}: {
  children: ReactNode;
  right?: ReactNode;
  className?: string;
}) => (
  <div className={cn("mb-2 flex items-center justify-between", className)}>
    <div className="eyebrow">{children}</div>
    {right}
  </div>
);

export const Card = ({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "rounded-[14px] border border-hairline bg-surface shadow-soft",
      className,
    )}
    {...rest}
  >
    {children}
  </div>
);

export type HeatStatus = "hot" | "warm" | "cold" | "in-contract" | string;

const statusStyle: Record<string, string> = {
  hot: "bg-brand-red-soft text-brand-red",
  warm: "bg-warn-soft text-warn",
  cold: "bg-hover text-ink-3",
  "in-contract": "bg-good-soft text-good",
};

export const StatusChip = ({
  status,
  className,
}: {
  status?: HeatStatus | null;
  className?: string;
}) => {
  if (!status) return null;
  const label =
    status === "in-contract"
      ? "In contract"
      : status.charAt(0).toUpperCase() + status.slice(1);
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-semibold",
        statusStyle[status] ?? "bg-hover text-ink-2",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {label}
    </span>
  );
};

export const scoreTone = (score: number | null | undefined) =>
  score == null
    ? "text-ink-3 bg-hover"
    : score >= 70
      ? "text-good bg-good-soft"
      : score >= 50
        ? "text-warn bg-warn-soft"
        : "text-brand-red bg-brand-red-soft";

export const ScorePill = ({
  score,
  className,
}: {
  score?: number | null;
  className?: string;
}) =>
  score == null ? null : (
    <span
      className={cn(
        "num inline-flex h-5 min-w-8 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
        scoreTone(score),
        className,
      )}
      title={`Call score ${score} of 100`}
    >
      {score}
    </span>
  );

export const strengthLabel = (s?: number | null) =>
  s == null ? "Unknown" : s >= 0.66 ? "High" : s >= 0.33 ? "Medium" : "Low";

export const StrengthSignal = ({
  strength,
  withLabel = false,
}: {
  strength?: number | null;
  withLabel?: boolean;
}) => {
  const label = strengthLabel(strength);
  const Icon =
    strength == null
      ? Signal
      : strength >= 0.66
        ? SignalHigh
        : strength >= 0.33
          ? SignalMedium
          : SignalLow;
  return (
    <span
      className="inline-flex items-center gap-1 text-[12px] text-ink-2"
      title={`Network strength: ${label}`}
    >
      <Icon className="size-3.5 text-ink-3" aria-hidden />
      {withLabel && label}
    </span>
  );
};

export const PriorityFlag = ({ priority }: { priority?: number | null }) => {
  const p = priority ?? 2;
  const tone = p === 1 ? "text-brand-red" : p === 2 ? "text-warn" : "text-ink-3";
  return (
    <span
      className={cn("inline-flex items-center gap-0.5 text-[11px] font-semibold", tone)}
      title={`Priority ${p}`}
    >
      <Flag className="size-3" aria-hidden />P{p}
    </span>
  );
};

export const DueBadge = ({
  due,
  status,
  className,
}: {
  due?: string | null;
  status?: string;
  className?: string;
}) => {
  const late = daysLate(due, status);
  return (
    <span
      className={cn(
        "num whitespace-nowrap text-[12px]",
        late > 0 ? "font-semibold text-brand-red" : "text-ink-3",
        className,
      )}
    >
      {dueLabel(due, status)}
    </span>
  );
};

/** Every AI claim shows its evidence (PRD 6.2, 8.2.3). */
export const EvidenceHover = ({
  quote,
  tsSec,
  meetingId,
  meetingTitle,
  speaker,
  children,
}: {
  quote?: string | null;
  tsSec?: number | null;
  meetingId?: string | number | null;
  meetingTitle?: string | null;
  speaker?: string | null;
  children: ReactNode;
}) => {
  if (!quote && !meetingId) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="cursor-help" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm p-3 text-left">
        {quote && (
          <div className="flex gap-2 text-[12.5px] leading-snug">
            <Quote className="mt-0.5 size-3 shrink-0 opacity-60" />
            <span>{quote}</span>
          </div>
        )}
        {(meetingTitle || tsSec != null) && (
          <div className="mt-1.5 text-[11px] opacity-70">
            {speaker ? `${speaker}, ` : ""}
            {meetingTitle}
            {tsSec != null ? ` at ${formatSeconds(tsSec)}` : ""}
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
};

/** "From Annapurna meeting, 31:40" link to the transcript moment. */
export const SourceLink = ({
  meetingId,
  meetingTitle,
  tsSec,
  className,
}: {
  meetingId?: string | number | null;
  meetingTitle?: string | null;
  tsSec?: number | null;
  className?: string;
}) =>
  meetingId ? (
    <Link
      to={`/meetings/${meetingId}/show${tsSec != null ? `?tab=transcript&t=${tsSec}` : ""}`}
      className={cn(
        "inline-flex max-w-[220px] items-center gap-1 truncate text-[12px] text-ink-3 no-underline hover:text-ink hover:underline",
        className,
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <Video className="size-3 shrink-0" aria-hidden />
      <span className="truncate">
        {meetingTitle ?? "Meeting"}
        {tsSec != null ? `, ${formatSeconds(tsSec)}` : ""}
      </span>
    </Link>
  ) : null;

export const SourceIcon = ({
  source,
}: {
  source: "meeting" | "wispr" | "email" | "gmail" | "manual" | "note" | "calendar";
}) => {
  const Icon =
    source === "email" || source === "gmail"
      ? Mail
      : source === "calendar"
        ? Calendar
        : source === "manual" || source === "note"
          ? PenLine
          : Video;
  return <Icon className="size-3.5 shrink-0 text-ink-3" aria-label={source} />;
};

export const EmptyState = ({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-border px-6 py-12 text-center">
    {icon && <div className="text-ink-3">{icon}</div>}
    <div className="section-title text-ink">{title}</div>
    {body && <div className="max-w-md text-[13px] text-ink-3">{body}</div>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

/** AI text streams in word by word with a soft caret, then settles (PRD 8.2.2). */
export const TypingText = ({
  text,
  speedMs = 28,
  className,
  onDone,
}: {
  text: string;
  speedMs?: number;
  className?: string;
  onDone?: () => void;
}) => {
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const words = text.split(/(\s+)/);
  const [n, setN] = useState(reduce ? words.length : 0);
  const done = n >= words.length;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    if (reduce) return;
    setN(0);
    const id = setInterval(() => {
      setN((v) => {
        if (v >= words.length) {
          clearInterval(id);
          return v;
        }
        return v + 2;
      });
    }, speedMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  useEffect(() => {
    if (done) doneRef.current?.();
  }, [done]);
  return (
    <span className={className}>
      {words.slice(0, n).join("")}
      {!done && (
        <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-ink-3" />
      )}
    </span>
  );
};

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-border bg-hover px-1 font-sans text-[10.5px] text-ink-3">
    {children}
  </kbd>
);

export const Avatarish = ({
  name,
  size = 24,
  className,
}: {
  name?: string | null;
  size?: number;
  className?: string;
}) => {
  const initials = (name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const hue = [...(name ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0) % 10;
  return (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full text-[10px] font-semibold text-ink",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: `var(--avatar-${hue})`,
        fontSize: Math.max(9, size * 0.38),
      }}
      title={name ?? undefined}
      aria-hidden
    >
      {initials}
    </span>
  );
};
