// Daily brief (PRD 7.2): the morning push, Fireflies style. One full-height dark card that renders
// the same DailyBriefContent the 08:00 email uses (see buildDailyBrief.ts).
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  Forward,
  Mail,
  PenLine,
  Snowflake,
  Trophy,
  Video,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { BriefLine, DailyBriefContent } from "../types";
import { SourceIcon } from "../shared/ui";
import { useDailyBrief } from "./useDailyBrief";

type SectionKey = Exclude<keyof DailyBriefContent, "date">;

const BRIEF_SECTIONS: {
  key: SectionKey;
  label: string;
  icon: ComponentType<{ className?: string }>;
  empty: string;
}[] = [
  { key: "blockers", label: "Blockers", icon: AlertTriangle, empty: "Nothing is blocked. Nice." },
  { key: "today", label: "Today", icon: CalendarDays, empty: "No calls on the calendar today." },
  { key: "follow_ups", label: "Follow-ups due", icon: Forward, empty: "No follow-ups due." },
  { key: "going_cold", label: "Hot leads going cold", icon: Snowflake, empty: "Every hot lead heard from you this week." },
  { key: "wins", label: "Wins", icon: Trophy, empty: "No wins logged in the last 24 hours yet." },
];

const briefDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

/** A meta line is red only when it says something is late (colour means something). */
const isLateMeta = (meta?: string | null) =>
  !!meta && /(\d+d late|overdue|Waiting \d+ days)/.test(meta);

export const BriefLineItem = ({ line, compact }: { line: BriefLine; compact?: boolean }) => {
  const body = (
    <>
      <span className="flex items-start gap-2">
        <span
          className={cn(
            "text-ink",
            compact ? "line-clamp-1 text-[13px]" : "text-[14.5px] leading-snug",
          )}
        >
          {line.text}
        </span>
        <span className="mt-[3px]">
          <SourceIcon source={line.source} />
        </span>
      </span>
      {line.meta && (
        <span
          className={cn(
            "mt-0.5 block text-[13px] leading-snug",
            compact && "line-clamp-1 text-[12px]",
            isLateMeta(line.meta) ? "num text-brand-red" : "text-ink-3",
          )}
        >
          {line.meta}
        </span>
      )}
    </>
  );
  return (
    <li className="relative pl-5">
      <span className="absolute left-1 top-[9px] size-1 rounded-full bg-ink-3" aria-hidden />
      {line.link ? (
        <Link
          to={line.link}
          className="-mx-2 block rounded-lg px-2 py-1.5 no-underline transition-colors hover:bg-hover"
        >
          {body}
        </Link>
      ) : (
        <div className="py-1.5">{body}</div>
      )}
    </li>
  );
};

const BriefSection = ({
  section,
  lines,
}: {
  section: (typeof BRIEF_SECTIONS)[number];
  lines: BriefLine[];
}) => {
  const [all, setAll] = useState(false);
  const LIMIT = 6;
  const shown = all ? lines : lines.slice(0, LIMIT);
  const Icon = section.icon;
  return (
    <section className="rise-in" aria-labelledby={`brief-${section.key}`}>
      <h2
        id={`brief-${section.key}`}
        className="mb-2 flex items-center gap-2.5 text-[16px] font-medium text-ink-2"
      >
        <Icon className="size-4 text-ink-3" />
        {section.label}
        {lines.length > 0 && (
          <span className="num text-[12px] font-semibold text-ink-3">{lines.length}</span>
        )}
      </h2>
      {lines.length === 0 ? (
        <p className="pl-5 text-[13px] text-ink-3">{section.empty}</p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((line, i) => (
            <BriefLineItem key={`${line.text}-${i}`} line={line} />
          ))}
        </ul>
      )}
      {lines.length > LIMIT && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="ml-5 mt-1 inline-flex h-11 items-center gap-1 text-[12.5px] text-ink-3 hover:text-ink md:h-8"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", all && "rotate-180")} />
          {all ? "Show less" : `Show ${lines.length - LIMIT} more`}
        </button>
      )}
    </section>
  );
};

export const DailyBriefPage = () => {
  const { content, isPending, error } = useDailyBrief();
  return (
    <div className="mx-auto flex min-h-full max-w-[760px] flex-col">
      <div
        className="dark flex flex-1 flex-col rounded-[14px] border border-hairline bg-surface px-6 py-7 text-ink shadow-lift md:px-12 md:py-10"
        style={{ minHeight: "calc(100dvh - 140px)" }}
      >
        <header className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-medium tracking-[-0.02em] text-ink">Daily brief</h1>
            {content && (
              <p className="mt-1 text-[13px] text-ink-3">{briefDate(content.date)}</p>
            )}
          </div>
          <div className="flex items-center gap-3 pt-2 text-ink-3" aria-label="Sources: meetings, email, notes">
            <Video className="size-4" />
            <Mail className="size-4" />
            <PenLine className="size-4" />
          </div>
        </header>

        {error ? (
          <p className="text-[13px] text-ink-3">Could not load the brief: {(error as Error).message}</p>
        ) : isPending || !content ? (
          <div className="flex flex-col gap-6">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {BRIEF_SECTIONS.map((s) => (
              <BriefSection key={s.key} section={s} lines={content[s.key]} />
            ))}
          </div>
        )}

        <footer className="mt-auto pt-10 text-[12px] text-ink-3">
          The same brief lands in your inbox at 8:00. Lines link to the call they came from.
        </footer>
      </div>
    </div>
  );
};

DailyBriefPage.path = "/brief";
