// Pure helpers for scorecards and the team view: joined rows, weekly trend, average dims.
import type { Identifier } from "ra-core";
import type { MeetingListItem, Scorecard, ScorecardRubric } from "../types";

export type ScoredMeeting = {
  sc: Scorecard;
  meeting: MeetingListItem;
  ownerId: Identifier | null;
  talkPct: number | null;
  questions: number | null;
};

export const joinScored = (
  scorecards: Scorecard[],
  meetings: MeetingListItem[],
): ScoredMeeting[] => {
  const byId = new Map(meetings.map((m) => [String(m.id), m]));
  const out: ScoredMeeting[] = [];
  for (const sc of scorecards) {
    const m = byId.get(String(sc.meeting_id));
    // Personal calls (therapy, watching clips) are not sales calls: keep them out of the averages.
    if (!m || m.is_private || m.meeting_type === "personal") continue;
    const self = (sc.talk ?? []).find((t) => t.is_self);
    out.push({
      sc,
      meeting: m,
      ownerId: m.owner_sales_id ?? null,
      talkPct: self?.pct ?? null,
      questions: sc.questions_by_owner ?? self?.questions ?? null,
    });
  }
  return out.sort((a, b) =>
    (b.meeting.started_at ?? "").localeCompare(a.meeting.started_at ?? ""),
  );
};

/** Monday of the week, as YYYY-MM-DD (local time). */
export const weekStart = (iso: string) => {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export type TrendSeries = {
  ownerId: string;
  points: { week: string; avg: number; n: number }[];
};

/** Average overall score per week, per member. */
export const weeklyTrend = (rows: ScoredMeeting[]): { weeks: string[]; series: TrendSeries[] } => {
  const acc = new Map<string, Map<string, { sum: number; n: number }>>();
  const weeks = new Set<string>();
  for (const r of rows) {
    if (r.sc.overall == null || !r.meeting.started_at) continue;
    const w = weekStart(r.meeting.started_at);
    weeks.add(w);
    const owner = String(r.ownerId ?? "none");
    let m = acc.get(owner);
    if (!m) acc.set(owner, (m = new Map()));
    const cur = m.get(w) ?? { sum: 0, n: 0 };
    m.set(w, { sum: cur.sum + r.sc.overall, n: cur.n + 1 });
  }
  const sortedWeeks = [...weeks].sort();
  return {
    weeks: sortedWeeks,
    series: [...acc.entries()].map(([ownerId, m]) => ({
      ownerId,
      points: sortedWeeks
        .filter((w) => m.has(w))
        .map((w) => ({ week: w, avg: Math.round(m.get(w)!.sum / m.get(w)!.n), n: m.get(w)!.n })),
    })),
  };
};

/** Average 0 to 10 score per dimension key. */
export const averageDims = (rows: ScoredMeeting[]) => {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const r of rows)
    for (const [k, v] of Object.entries(r.sc.dims ?? {})) {
      if (typeof v?.score !== "number") continue;
      const cur = acc.get(k) ?? { sum: 0, n: 0 };
      acc.set(k, { sum: cur.sum + v.score, n: cur.n + 1 });
    }
  return Object.fromEntries(
    [...acc.entries()].map(([k, { sum, n }]) => [k, Math.round((sum / n) * 10) / 10]),
  ) as Record<string, number>;
};

export const DIM_FALLBACK: Record<string, string> = {
  discovery: "Discovery",
  next_steps: "Next steps",
  pricing: "Pricing",
  rapport: "Rapport",
  interest: "Interest",
  client_interest: "Interest",
};

/** Dimension columns: the rubric's order first, then any other keys found in the data. */
export const dimColumns = (rubric: ScorecardRubric | undefined, rows: ScoredMeeting[]) => {
  const keys: { key: string; label: string }[] = (rubric?.criteria ?? []).map((c) => ({
    key: c.key,
    label: c.label,
  }));
  for (const r of rows)
    for (const k of Object.keys(r.sc.dims ?? {}))
      if (!keys.some((x) => x.key === k))
        keys.push({ key: k, label: DIM_FALLBACK[k] ?? k.replace(/_/g, " ") });
  return keys.slice(0, 6);
};

export const weightsSum = (criteria: { weight: number }[]) =>
  Math.round(criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0) * 1000) / 1000;

export const weightsValid = (criteria: { weight: number }[]) =>
  criteria.length > 0 &&
  Math.abs(weightsSum(criteria) - 1) < 0.001 &&
  criteria.every((c) => Number(c.weight) > 0);

export const slugKey = (label: string) =>
  label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "") || "criterion";
