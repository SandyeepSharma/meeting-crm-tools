// Pure rules for the Team view (PRD 7.14, 7.15): board columns, stale tags, coaching flags and
// the "this month vs last month vs top performer" sentences.
import type { Identifier } from "ra-core";
import type { PromiseRow } from "../../types";
import type { MeetingListItem, ScorecardMoment } from "../types";
import type { ScoredMeeting } from "../scorecards/scoreUtils";

const DAY = 86400000;

export const daysSinceUpdate = (t: Pick<PromiseRow, "updated_at" | "created_at">, now = Date.now()) => {
  const at = t.updated_at ?? t.created_at;
  return at ? Math.floor((now - new Date(at).getTime()) / DAY) : 0;
};

/** Recheck rule: 3 days without an update is stale (amber), 7 days is red. */
export const staleLevel = (days: number): "none" | "stale" | "red" =>
  days >= 7 ? "red" : days >= 3 ? "stale" : "none";

export type BoardColumn = "todo" | "doing" | "stuck" | "done";

export const BOARD_COLUMNS: { key: BoardColumn; label: string; hint: string }[] = [
  { key: "todo", label: "To do", hint: "Open" },
  { key: "doing", label: "Doing", hint: "Ready for review" },
  { key: "stuck", label: "Stuck", hint: "Open, no update for 3+ days" },
  { key: "done", label: "Done", hint: "Closed" },
];

export const boardColumn = (t: Pick<PromiseRow, "status" | "updated_at" | "created_at">, now = Date.now()): BoardColumn | null => {
  if (t.status === "done") return "done";
  if (t.status === "ready_for_review") return "doing";
  if (t.status === "dropped") return null;
  return daysSinceUpdate(t, now) >= 3 ? "stuck" : "todo";
};

/** The status a drop into a column writes. Stuck is computed, so it takes no drops. */
export const statusForColumn = (c: BoardColumn) =>
  c === "done" ? "done" : c === "doing" ? "ready_for_review" : c === "todo" ? "open" : null;

export type CoachingFlag = { kind: "low_score" | "anger" | "objection" | "no_next_step"; label: string; t_sec?: number };

export const coachingFlags = (
  r: ScoredMeeting,
  moments: ScorecardMoment[],
): CoachingFlag[] => {
  const flags: CoachingFlag[] = [];
  if (r.sc.overall != null && r.sc.overall < 60)
    flags.push({ kind: "low_score", label: `Score ${r.sc.overall}, below 60` });
  const mine = moments.filter((m) => String(m.meeting_id) === String(r.meeting.id));
  const anger = mine.find((m) => m.kind === "anger");
  if (anger) flags.push({ kind: "anger", label: "Client anger", t_sec: anger.t_sec });
  const objection = mine.find((m) => m.kind === "objection" && m.sentiment <= -2);
  if (objection) flags.push({ kind: "objection", label: "Strong objection", t_sec: objection.t_sec });
  if (r.sc.next_step_locked === false)
    flags.push({ kind: "no_next_step", label: "No next step locked" });
  return flags;
};

type Period = { start: number; end: number };

export const monthPeriods = (now = new Date()) => {
  const thisStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  return {
    thisMonth: { start: thisStart, end: now.getTime() },
    lastMonth: { start: lastStart, end: thisStart },
  };
};

const inPeriod = (iso: string | null | undefined, p: Period) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= p.start && t < p.end + 1;
};

export type PeriodStats = {
  calls: number;
  scored: number;
  avgScore: number | null;
  talkPct: number | null;
  questionsPerCall: number | null;
  nextStepRate: number | null;
  nextStepLocked: number;
};

export const periodStats = (
  ownerId: Identifier,
  meetings: Pick<MeetingListItem, "owner_sales_id" | "started_at" | "is_private" | "status">[],
  scored: ScoredMeeting[],
  p: Period,
): PeriodStats => {
  const calls = meetings.filter(
    (m) =>
      String(m.owner_sales_id) === String(ownerId) &&
      !m.is_private &&
      m.status !== "scheduled" &&
      inPeriod(m.started_at, p),
  ).length;
  const rows = scored.filter(
    (r) => String(r.ownerId) === String(ownerId) && inPeriod(r.meeting.started_at, p),
  );
  const avg = (xs: number[]) =>
    xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  const locked = rows.filter((r) => r.sc.next_step_locked).length;
  const qs = rows.map((r) => r.questions).filter((x): x is number => x != null);
  return {
    calls,
    scored: rows.length,
    avgScore: avg(rows.map((r) => r.sc.overall).filter((x): x is number => x != null)),
    talkPct: avg(rows.map((r) => r.talkPct).filter((x): x is number => x != null)),
    questionsPerCall: qs.length ? Math.round((qs.reduce((a, b) => a + b, 0) / qs.length) * 10) / 10 : null,
    nextStepRate: rows.length ? Math.round((locked / rows.length) * 100) : null,
    nextStepLocked: locked,
  };
};

const trend = (now: number | null, before: number | null, unit = "") => {
  if (now == null) return "";
  if (before == null) return "";
  if (now === before) return `, the same as last month`;
  return `, ${now > before ? "up" : "down"} from ${before}${unit} last month`;
};

/** Oliv-style plain sentences: this month vs last month vs the top performer. */
export const comparisonSentences = (
  firstName: string,
  cur: PeriodStats,
  prev: PeriodStats,
  top: { name: string; stats: PeriodStats; isSelf: boolean; ofMany: boolean } | null,
): string[] => {
  const out: string[] = [];
  out.push(
    `${firstName} took ${cur.calls} call${cur.calls === 1 ? "" : "s"} this month${trend(cur.calls, prev.calls)}.`,
  );
  if (cur.avgScore != null) {
    let s = `Average call score is ${cur.avgScore}${trend(cur.avgScore, prev.avgScore)}.`;
    if (top && !top.isSelf && top.stats.avgScore != null)
      s += ` The top performer, ${top.name}, averages ${top.stats.avgScore}.`;
    else if (top?.isSelf && top.ofMany) s += ` That is the best on the team this month.`;
    out.push(s);
  } else {
    out.push(`No scored calls this month yet${prev.avgScore != null ? `; last month averaged ${prev.avgScore}` : ""}.`);
  }
  if (cur.talkPct != null) {
    let s = `${firstName} talked ${cur.talkPct}% of the time${trend(cur.talkPct, prev.talkPct, "%")}`;
    if (top && !top.isSelf && top.stats.talkPct != null) s += `, against ${top.stats.talkPct}% for ${top.name}`;
    s += cur.talkPct > 60 ? ". Listening more would help." : ".";
    out.push(s);
  }
  if (cur.questionsPerCall != null)
    out.push(
      `${cur.questionsPerCall} questions asked per call${trend(cur.questionsPerCall, prev.questionsPerCall)}.`,
    );
  if (cur.scored > 0)
    out.push(
      `A dated next step was locked on ${cur.nextStepLocked} of ${cur.scored} scored call${cur.scored === 1 ? "" : "s"}${
        prev.nextStepRate != null ? `, against ${prev.nextStepRate}% last month` : ""
      }.`,
    );
  return out;
};

export const parseClock = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const parts = t.split(":").map((x) => Number(x));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
};
