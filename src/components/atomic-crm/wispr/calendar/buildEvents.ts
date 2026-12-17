// Turns CRM rows into calendar events (PRD 7.8). Pure, so the People follow-up view and the
// Calendar page share one set of rules.
import type { Identifier } from "ra-core";

import type {
  Contact,
  Dossier,
  ExtractedEvent,
  MeetingListItem,
  PromiseRow,
} from "../../types";

export type CalendarKind =
  "recorded" | "scheduled" | "follow_up" | "promise" | "extracted";

export const calendarKinds: { value: CalendarKind; label: string }[] = [
  { value: "recorded", label: "Recorded calls" },
  { value: "scheduled", label: "Scheduled" },
  { value: "follow_up", label: "Follow-ups" },
  { value: "promise", label: "Promises due" },
  { value: "extracted", label: "Dates from calls" },
];

export type CalendarFilters = {
  salesId?: Identifier | null;
  companyId?: Identifier | null;
  kinds: CalendarKind[];
};

export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  kind: CalendarKind;
  link?: string;
  contactId?: Identifier | null;
  meetingId?: Identifier | null;
  prepReady?: boolean;
  sub?: string;
  editable?: boolean;
  late?: boolean;
};

export const kindOrder: Record<CalendarKind, number> = {
  recorded: 0,
  scheduled: 1,
  follow_up: 2,
  extracted: 3,
  promise: 4,
};

export const contactName = (c: Pick<Contact, "first_name" | "last_name">) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

const sameId = (a: Identifier | null | undefined, b: Identifier | null | undefined) =>
  a != null && b != null && String(a) === String(b);

export const isScheduledMeeting = (m: Pick<MeetingListItem, "status" | "started_at">, now = Date.now()) =>
  m.status === "scheduled" ||
  (m.started_at != null && new Date(m.started_at).getTime() > now);

/** A short calendar label: "Annapurna (Lalitha Iyer)" stays, "Iyer, 2nd call" becomes "Iyer". */
const shortTitle = (title: string) => title.split(",")[0].trim();

export const buildCalendarEvents = ({
  meetings = [],
  dossiers = [],
  contacts = [],
  promises = [],
  extracted = [],
  filters,
  now = Date.now(),
}: {
  meetings?: MeetingListItem[];
  dossiers?: Dossier[];
  contacts?: Contact[];
  promises?: PromiseRow[];
  extracted?: ExtractedEvent[];
  filters: CalendarFilters;
  now?: number;
}): CalendarEvent[] => {
  const { salesId, companyId, kinds } = filters;
  const want = new Set(kinds);
  const prepFor = new Set(dossiers.map((d) => String(d.meeting_id)));
  const contactById = new Map(contacts.map((c) => [String(c.id), c]));
  const events: CalendarEvent[] = [];

  for (const m of meetings) {
    if (!m.started_at || m.is_private) continue;
    if (salesId != null && !sameId(m.owner_sales_id, salesId)) continue;
    if (companyId != null && !sameId(m.company_id, companyId)) continue;
    const scheduled = isScheduledMeeting(m, now);
    const kind: CalendarKind = scheduled ? "scheduled" : "recorded";
    if (!want.has(kind)) continue;
    const end =
      m.ended_at ??
      (m.duration_min
        ? new Date(new Date(m.started_at).getTime() + m.duration_min * 60000).toISOString()
        : undefined);
    events.push({
      id: `m-${m.id}`,
      title: shortTitle(m.title),
      start: m.started_at,
      end,
      allDay: false,
      kind,
      meetingId: m.id,
      prepReady: scheduled && prepFor.has(String(m.id)),
      link: `/meetings/${m.id}/show${scheduled ? "?tab=prep" : ""}`,
      sub: m.company_name ?? undefined,
    });
  }

  if (want.has("follow_up")) {
    for (const c of contacts) {
      if (!c.next_follow_up) continue;
      if (salesId != null && !sameId(c.sales_id, salesId)) continue;
      if (companyId != null && !sameId(c.company_id, companyId)) continue;
      events.push({
        id: `f-${c.id}`,
        title: contactName(c),
        start: c.next_follow_up.slice(0, 10),
        allDay: true,
        kind: "follow_up",
        contactId: c.id,
        link: `/contacts/${c.id}/show`,
        sub: c.company_name ?? undefined,
        editable: true,
      });
    }
  }

  if (want.has("promise")) {
    for (const p of promises) {
      if (!p.due_date || (p.status && !["open", "ready_for_review", "snoozed"].includes(p.status)))
        continue;
      const owner = p.owner_sales_id ?? p.sales_id;
      if (salesId != null && !sameId(owner, salesId)) continue;
      if (companyId != null && !sameId(p.company_id, companyId)) continue;
      const who =
        p.direction === "they_owe"
          ? (p.owner_contact_name ?? p.contact_name ?? "They")
          : "You";
      events.push({
        id: `p-${p.id}`,
        title: p.text,
        start: p.due_date.slice(0, 10),
        allDay: true,
        kind: "promise",
        contactId: p.contact_id,
        meetingId: p.meeting_id,
        link: p.meeting_id ? `/meetings/${p.meeting_id}/show` : "/action-items",
        late: p.days_late > 0,
        sub: `${who} owe${who === "You" || who === "They" ? "" : "s"}${p.days_late > 0 ? `, ${p.days_late}d late` : ""}`,
      });
    }
  }

  if (want.has("extracted")) {
    for (const e of extracted) {
      if (!e.event_date) continue;
      const c = e.contact_id != null ? contactById.get(String(e.contact_id)) : undefined;
      if (salesId != null && c && !sameId(c.sales_id, salesId)) continue;
      if (companyId != null && !sameId(e.company_id ?? c?.company_id, companyId)) continue;
      events.push({
        id: `e-${e.id}`,
        title: e.title,
        start: e.event_date.slice(0, 10),
        allDay: true,
        kind: "extracted",
        contactId: e.contact_id,
        meetingId: e.meeting_id,
        link: e.meeting_id ? `/meetings/${e.meeting_id}/show` : undefined,
        sub: e.is_approximate ? "Approximate date, from a call" : "From a call",
      });
    }
  }

  return events;
};

/** People grouped by their next follow-up day (YYYY-MM-DD). */
export const groupFollowUps = (contacts: Contact[]) => {
  const byDay = new Map<string, Contact[]>();
  for (const c of contacts) {
    if (!c.next_follow_up) continue;
    const day = c.next_follow_up.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), c]);
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
};
