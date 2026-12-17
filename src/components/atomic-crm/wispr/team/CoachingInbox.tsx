// Coaching inbox (PRD 7.14, Gong pattern): calls flagged for review (score under 60, client
// anger, a strong objection, or no next step). The admin leaves timestamped comments.
import type { Identifier } from "ra-core";
import { useCreate, useGetIdentity, useGetList, useNotify } from "ra-core";
import { useState } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

import { formatSeconds, relativeTime, shortDate } from "../shared/dates";
import { Card, EmptyState, ScorePill, SectionLabel } from "../shared/ui";
import type { CoachingComment, ScorecardMoment } from "../types";
import type { ScoredMeeting } from "../scorecards/scoreUtils";
import { coachingFlags, parseClock } from "./teamUtils";

export const CoachingInbox = ({
  rows,
  canComment,
}: {
  rows: ScoredMeeting[];
  canComment: boolean;
}) => {
  const ids = rows.map((r) => r.meeting.id);
  const inIds = `(${ids.join(",")})`;
  const { data: moments } = useGetList<ScorecardMoment>(
    "scorecard_moments",
    { pagination: { page: 1, perPage: 2000 }, sort: { field: "t_sec", order: "ASC" }, filter: { "meeting_id@in": inIds } },
    { enabled: ids.length > 0 },
  );
  const { data: comments, refetch } = useGetList<CoachingComment>(
    "coaching_comments",
    { pagination: { page: 1, perPage: 2000 }, sort: { field: "created_at", order: "ASC" }, filter: { "meeting_id@in": inIds } },
    { enabled: ids.length > 0 },
  );
  const flagged = rows
    .map((r) => ({ r, flags: coachingFlags(r, moments ?? []) }))
    .filter((x) => x.flags.length > 0);

  return (
    <div>
      <SectionLabel right={<span className="num text-[11px] text-ink-3">{flagged.length}</span>}>
        Coaching inbox
      </SectionLabel>
      {flagged.length === 0 ? (
        <EmptyState title="Nothing to review" body="No low scores, anger, strong objections or calls without a next step." />
      ) : (
        <div className="flex flex-col gap-3">
          {flagged.map(({ r, flags }) => (
            <FlaggedCall
              key={String(r.meeting.id)}
              row={r}
              flags={flags}
              comments={(comments ?? []).filter((c) => String(c.meeting_id) === String(r.meeting.id))}
              canComment={canComment}
              onAdded={refetch}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const FlaggedCall = ({
  row,
  flags,
  comments,
  canComment,
  onAdded,
}: {
  row: ScoredMeeting;
  flags: ReturnType<typeof coachingFlags>;
  comments: CoachingComment[];
  canComment: boolean;
  onAdded: () => void;
}) => {
  const firstAt = flags.find((f) => f.t_sec != null)?.t_sec;
  const [clock, setClock] = useState(firstAt != null ? formatSeconds(firstAt) : "");
  const [text, setText] = useState("");
  const [create, { isPending }] = useCreate<CoachingComment>();
  const { identity } = useGetIdentity();
  const notify = useNotify();
  const mid: Identifier = row.meeting.id;

  const add = async () => {
    const t = parseClock(clock);
    if (clock.trim() && t == null) {
      notify("Write the time as mm:ss, like 19:00", { type: "warning" });
      return;
    }
    try {
      await create(
        "coaching_comments",
        { data: { meeting_id: mid, sales_id: identity?.id ?? null, t_sec: t, text: text.trim(), created_at: new Date().toISOString() } },
        { returnPromise: true },
      );
      setText("");
      onAdded();
    } catch (e) {
      notify((e as Error).message || "Could not add the comment", { type: "error" });
    }
  };

  return (
    <Card className="p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            to={`/meetings/${mid}/show?tab=scorecard`}
            className="block truncate text-[13.5px] font-medium text-ink no-underline hover:underline"
          >
            {row.meeting.title}
          </Link>
          <div className="text-[11.5px] text-ink-3">{shortDate(row.meeting.started_at)}</div>
        </div>
        <ScorePill score={row.sc.overall} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {flags.map((f) => {
          const chip = (
            <span
              className={cn(
                "inline-flex h-6 items-center rounded-full px-2 text-[11.5px] font-medium",
                f.kind === "no_next_step" ? "bg-warn-soft text-warn" : "bg-brand-red-soft text-brand-red",
              )}
            >
              {f.label}
              {f.t_sec != null ? ` at ${formatSeconds(f.t_sec)}` : ""}
            </span>
          );
          return f.t_sec != null ? (
            <Link key={f.kind} to={`/meetings/${mid}/show?tab=transcript&t=${f.t_sec}`} className="no-underline">
              {chip}
            </Link>
          ) : (
            <span key={f.kind}>{chip}</span>
          );
        })}
      </div>

      {comments.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2 border-t border-hairline pt-3">
          {comments.map((c) => (
            <li key={String(c.id)} className="flex gap-2 text-[12.5px]">
              {c.t_sec != null ? (
                <Link
                  to={`/meetings/${mid}/show?tab=transcript&t=${c.t_sec}`}
                  className="num shrink-0 rounded-md bg-hover px-1.5 text-[11.5px] leading-5 text-accent-ink no-underline hover:underline"
                >
                  {formatSeconds(c.t_sec)}
                </Link>
              ) : null}
              <span className="min-w-0 text-ink-2">
                {c.text} <span className="text-[11px] text-ink-3">{relativeTime(c.created_at)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {canComment && (
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add();
          }}
        >
          <input
            value={clock}
            onChange={(e) => setClock(e.target.value)}
            placeholder="mm:ss"
            aria-label="Time in the call"
            className="num h-10 w-16 shrink-0 rounded-lg border border-border bg-surface px-2 text-[16px] text-ink md:h-8 md:text-[12.5px]"
          />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Leave a coaching note"
            aria-label="Coaching note"
            className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 text-[16px] text-ink md:h-8 md:text-[12.5px]"
          />
          <button
            type="submit"
            disabled={!text.trim() || isPending}
            className="h-10 shrink-0 rounded-lg bg-ink px-3 text-[12.5px] font-medium text-page disabled:opacity-40 md:h-8"
          >
            Add
          </button>
        </form>
      )}
    </Card>
  );
};
