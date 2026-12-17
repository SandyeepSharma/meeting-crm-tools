// Builds the Weekly digest (PRD 7.16) from plain rows. Pure and free of React so the Monday email
// job can render the same content as the screen.
import type { Contact, Deal, PromiseRow } from "../../types";
import type {
  Dossier,
  MeetingListItem,
  PriceMention,
  Scorecard,
  WeeklyDigestContent,
} from "../types";
import { localDay } from "../brief/buildDailyBrief";

export type WeeklyDigestInput = {
  /** Monday of the digest week, YYYY-MM-DD (local). */
  weekStart: string;
  meetings: MeetingListItem[];
  tasks: PromiseRow[];
  scorecards?: Scorecard[];
  priceMentions?: PriceMention[];
  deals?: Deal[];
  contacts?: Contact[];
  dossiers?: Dossier[];
};

const DAY = 86400000;

const parseDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const addDays = (day: string, n: number) => {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return localDay(d);
};

/** Monday (YYYY-MM-DD) of the week containing `date`. */
export const mondayOf = (date: Date | string) => {
  const d = typeof date === "string" ? parseDay(localDay(date)) : new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d);
};

const dayDiff = (a: string, b: string) =>
  Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);

const inRange = (value: string | null | undefined, from: string, to: string) => {
  if (!value) return false;
  const day = localDay(value);
  return day >= from && day <= to;
};

const name = (c: Contact) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Someone";

export const buildWeeklyDigest = ({
  weekStart,
  meetings,
  tasks,
  scorecards = [],
  priceMentions = [],
  deals = [],
  contacts = [],
  dossiers = [],
}: WeeklyDigestInput): WeeklyDigestContent => {
  const weekEnd = addDays(weekStart, 6);
  const inWeek = meetings.filter((m) => inRange(m.started_at, weekStart, weekEnd));
  const minutes = inWeek.reduce(
    (sum, m) =>
      sum +
      (m.duration_min ??
        (m.started_at && m.ended_at
          ? (new Date(m.ended_at).getTime() - new Date(m.started_at).getTime()) / 60000
          : 0)),
    0,
  );

  const scored = inWeek
    .filter((m) => m.score != null)
    .sort((a, b) => (b.score as number) - (a.score as number));
  const toCall = (m: MeetingListItem) => ({
    meeting_id: m.id,
    title: m.title,
    score: m.score as number,
  });
  const top = scored.slice(0, 3);
  const weakestMeeting =
    scored.length > 1 ? scored[scored.length - 1] : null;
  const weakestCard = weakestMeeting
    ? scorecards.find((s) => s.meeting_id === weakestMeeting.id)
    : null;
  const weakest_call = weakestMeeting
    ? {
        ...toCall(weakestMeeting),
        tip:
          weakestCard?.coaching?.[0] ??
          weakestCard?.reflection_question ??
          "Lock a dated next step before the call ends.",
      }
    : null;

  const mine = tasks.filter((t) => t.direction !== "they_owe");
  const made = mine.filter((t) => inRange(t.created_at, weekStart, weekEnd)).length;
  const kept = mine.filter(
    (t) => t.status === "done" && inRange(t.done_date, weekStart, weekEnd),
  ).length;
  const late = mine.filter(
    (t) => t.status === "open" && t.due_date && localDay(t.due_date) < addDays(weekEnd, 1),
  ).length;

  const weekIds = new Set(inWeek.map((m) => m.id));
  const money = priceMentions
    .filter((p) => p.meeting_id != null && weekIds.has(p.meeting_id))
    .map((p) => ({ text: p.text, meeting_id: p.meeting_id }));

  const deals_moved = deals
    .filter((d) => inRange(d.stage_entered_at, weekStart, weekEnd))
    .map((d) => ({ deal_id: d.id, name: d.name, stage: d.stage }));

  const new_people = contacts
    .filter((c) => inRange(c.first_seen, weekStart, weekEnd))
    .map((c) => ({ contact_id: c.id, name: name(c) }));

  const went_cold = contacts
    .filter((c) => c.status === "cold" && c.last_seen)
    .map((c) => ({
      contact_id: c.id,
      name: name(c),
      days: dayDiff(localDay(c.last_seen), addDays(weekEnd, 1)),
    }))
    .filter((c) => c.days >= 14)
    .sort((a, b) => a.days - b.days)
    .slice(0, 5);

  const nextStart = addDays(weekStart, 7);
  const nextEnd = addDays(weekStart, 13);
  const next_week = meetings
    .filter((m) => inRange(m.started_at, nextStart, nextEnd))
    .sort((a, b) => (a.started_at ?? "").localeCompare(b.started_at ?? ""))
    .map((m) => ({
      meeting_id: m.id,
      title: m.title,
      date: m.started_at as string,
      prep_ready: dossiers.some((d) => d.meeting_id === m.id),
    }));

  return {
    week_start: weekStart,
    calls: inWeek.length,
    hours: Math.round((minutes / 60) * 10) / 10,
    top_calls: top.map(toCall),
    weakest_call,
    promises: { made, kept, late },
    money,
    deals_moved,
    new_people,
    went_cold,
    next_week,
  };
};

/** Plain text version for "Copy as email". */
export const digestToText = (d: WeeklyDigestContent) => {
  const lines: string[] = [];
  lines.push(`Week of ${d.week_start}`, "");
  lines.push(`${d.calls} calls, ${d.hours} hours.`);
  if (d.top_calls.length)
    lines.push("", "Best calls:", ...d.top_calls.map((c) => `- ${c.title} (${c.score})`));
  if (d.weakest_call)
    lines.push(
      "",
      `Weakest call: ${d.weakest_call.title} (${d.weakest_call.score})`,
      `Tip: ${d.weakest_call.tip}`,
    );
  lines.push(
    "",
    `Promises: ${d.promises.made} made, ${d.promises.kept} kept, ${d.promises.late} late.`,
  );
  const list = (title: string, items: string[]) =>
    items.length && lines.push("", `${title}:`, ...items.map((i) => `- ${i}`));
  list("Money discussed", d.money.map((m) => m.text));
  list("Deals moved", d.deals_moved.map((x) => `${x.name} to ${x.stage}`));
  list("New people", d.new_people.map((x) => x.name));
  list("Gone cold", d.went_cold.map((x) => `${x.name} (${x.days} days)`));
  list(
    "Next week",
    d.next_week.map(
      (x) => `${x.title}, ${x.date.slice(0, 10)}${x.prep_ready ? "" : " (no prep yet)"}`,
    ),
  );
  return lines.join("\n");
};
