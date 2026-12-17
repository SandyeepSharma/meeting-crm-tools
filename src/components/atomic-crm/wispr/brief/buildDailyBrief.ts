// Builds the Daily brief (PRD 7.2) from plain rows. Pure and free of React so the 07:45 email job
// can render the exact same content as the screen.
import type { Contact, Deal, PromiseRow } from "../../types";
import type {
  BriefLine,
  DailyBriefContent,
  Dossier,
  MeetingListItem,
} from "../types";

export type DailyBriefInput = {
  /** The moment the brief is built for; "today" is taken in the runtime's timezone. */
  now: Date;
  /** Promise ledger rows: open ones plus anything done recently. */
  tasks: PromiseRow[];
  meetings: MeetingListItem[];
  dossiers?: Dossier[];
  contacts?: Contact[];
  deals?: Deal[];
};

const DAY = 86400000;

/** YYYY-MM-DD of a date in the runtime's local timezone. */
export const localDay = (value: Date | string) => {
  const d = typeof value === "string" ? new Date(value) : value;
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
};

/** Whole days from day `a` to day `b` (both YYYY-MM-DD). */
const dayDiff = (a: string, b: string) => {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY);
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const taskLink = (t: PromiseRow) =>
  t.meeting_id != null
    ? `/meetings/${t.meeting_id}/show${t.evidence_ts_sec != null ? `?tab=transcript&t=${t.evidence_ts_sec}` : ""}`
    : "/action-items";

const taskSource = (t: PromiseRow): BriefLine["source"] =>
  t.meeting_id != null ? "meeting" : "manual";

const contactName = (c: Contact) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Someone";

const OPEN_DEAL_STAGES_EXCLUDED = new Set(["won", "lost"]);

export const buildDailyBrief = ({
  now,
  tasks,
  meetings,
  dossiers = [],
  contacts = [],
  deals = [],
}: DailyBriefInput): DailyBriefContent => {
  const today = localDay(now);
  const open = tasks.filter((t) => t.status === "open");

  // Blockers: what I owe that is late (oldest first), then what others owe me for 3+ days.
  const lateMine = open
    .filter((t) => t.direction !== "they_owe" && t.due_date && dayDiff(localDay(t.due_date), today) > 0)
    .map((t) => ({ t, late: dayDiff(localDay(t.due_date!), today) }))
    .sort((a, b) => b.late - a.late)
    .map<BriefLine>(({ t, late }) => ({
      text: t.text,
      source: taskSource(t),
      link: taskLink(t),
      meta: [`${late}d late`, t.contact_name].filter(Boolean).join(", "),
    }));

  const waiting = open
    .filter((t) => t.direction === "they_owe")
    .map((t) => {
      const ref = t.due_date ?? t.created_at;
      return { t, days: ref ? dayDiff(localDay(ref), today) : 0 };
    })
    .filter(({ days }) => days > 3)
    .sort((a, b) => b.days - a.days)
    .map<BriefLine>(({ t, days }) => ({
      text: t.text,
      source: taskSource(t),
      link: taskLink(t),
      meta: `Waiting ${plural(days, "day")}${t.contact_name ? ` on ${t.contact_name}` : ""}`,
    }));

  // Today: calls on today's calendar with a one-line prep from the dossier.
  const dossierByMeeting = new Map(dossiers.map((d) => [String(d.meeting_id), d]));
  const todayCalls = meetings
    .filter((m) => m.started_at && localDay(m.started_at) === today)
    .sort((a, b) => (a.started_at! < b.started_at! ? -1 : 1))
    .map<BriefLine>((m) => {
      const dossier = dossierByMeeting.get(String(m.id))?.content;
      const prep = m.is_private
        ? null
        : (dossier?.bring_this?.[0] ??
          dossier?.last_call_one_liner ??
          m.summary_en?.one_liner ??
          null);
      const upcoming = m.status === "scheduled";
      return {
        text: `${hhmm(m.started_at!)} ${m.title}`,
        source: upcoming ? "calendar" : "meeting",
        link: `/meetings/${m.id}/show${upcoming ? "?tab=prep" : ""}`,
        meta: prep,
      };
    });

  // Follow-ups due: people whose next follow-up is today or overdue, plus promises due today.
  const followPeople = contacts
    .filter((c) => c.next_follow_up && dayDiff(localDay(c.next_follow_up), today) >= 0)
    .map((c) => ({ c, overdue: dayDiff(localDay(c.next_follow_up!), today) }))
    .sort((a, b) => b.overdue - a.overdue)
    .map<BriefLine>(({ c, overdue }) => ({
      text: `Follow up with ${contactName(c)}`,
      source: "manual",
      link: `/contacts/${c.id}/show`,
      meta: overdue === 0 ? "Due today" : `${overdue}d overdue`,
    }));
  const dueToday = open
    .filter((t) => t.direction !== "they_owe" && t.due_date && localDay(t.due_date) === today)
    .map<BriefLine>((t) => ({
      text: t.text,
      source: taskSource(t),
      link: taskLink(t),
      meta: ["Due today", t.contact_name].filter(Boolean).join(", "),
    }));

  // Hot leads going cold: status hot and no meeting in 7+ days.
  const goingCold = contacts
    .filter((c) => c.status === "hot")
    .map((c) => {
      const last = c.last_meeting_at ?? c.last_seen ?? null;
      return { c, days: last ? dayDiff(localDay(last), today) : null };
    })
    .filter(({ days }) => days == null || days >= 7)
    .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999))
    .map<BriefLine>(({ c, days }) => ({
      text: contactName(c),
      source: "meeting",
      link: `/contacts/${c.id}/show`,
      meta: days == null ? "Never met on a call" : `No call in ${plural(days, "day")}`,
    }));

  // Wins: promises closed and deals won in the last 24 hours.
  const since = now.getTime() - DAY;
  const doneWins = tasks
    .filter((t) => t.status === "done" && t.done_date && new Date(t.done_date).getTime() >= since)
    .map<BriefLine>((t) => ({
      text: t.text,
      source: taskSource(t),
      link: taskLink(t),
      meta: t.direction === "they_owe" ? `Delivered${t.contact_name ? ` by ${t.contact_name}` : ""}` : "Done",
    }));
  const dealWins = deals
    .filter(
      (d) =>
        d.stage === "won" &&
        d.stage_entered_at &&
        new Date(d.stage_entered_at).getTime() >= since,
    )
    .map<BriefLine>((d) => ({
      text: `${d.name} won`,
      source: "manual",
      link: `/deals/${d.id}/show`,
      meta: "Deal moved to won",
    }));
  // Deals that moved to another open stage in the last day also count as progress.
  const dealMoves = deals
    .filter(
      (d) =>
        !OPEN_DEAL_STAGES_EXCLUDED.has(d.stage) &&
        d.stage_entered_at &&
        new Date(d.stage_entered_at).getTime() >= since,
    )
    .map<BriefLine>((d) => ({
      text: `${d.name} moved to ${d.stage.replace(/-/g, " ")}`,
      source: "manual",
      link: `/deals/${d.id}/show`,
      meta: null,
    }));

  return {
    date: today,
    blockers: [...lateMine, ...waiting],
    today: todayCalls,
    follow_ups: [...dueToday, ...followPeople],
    going_cold: goingCold,
    wins: [...doneWins, ...dealWins, ...dealMoves],
  };
};
