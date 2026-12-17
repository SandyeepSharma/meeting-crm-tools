// Relationship nudges for Home (PRD 7.1 "NUDGES"), computed in the browser from rows we already load.
import type { Identifier } from "ra-core";

import type { Contact, Deal, PromiseRow } from "../../types";
import type { MeetingListItem } from "../types";

export type Nudge = {
  key: string;
  kind: "quiet" | "late" | "no_price" | "strongest";
  /** Sentence before and after the person's name, so the name can be a button. */
  before: string;
  name?: string | null;
  after: string;
  contactId?: Identifier | null;
  link?: string | null;
};

const DAY = 86400000;
const fullName = (c: Contact) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

export const buildNudges = ({
  now,
  contacts,
  meetings,
  latePromises,
  deals,
}: {
  now: Date;
  contacts: Contact[];
  meetings: MeetingListItem[];
  latePromises: PromiseRow[];
  deals: Deal[];
}): Nudge[] => {
  const out: Nudge[] = [];
  const daysSince = (iso: string) => Math.floor((now.getTime() - new Date(iso).getTime()) / DAY);

  // 1. Hot and warm people you have not spoken to in 14+ days.
  contacts
    .filter((c) => c.status === "hot" || c.status === "warm")
    .map((c) => ({ c, last: c.last_meeting_at ?? c.last_seen ?? null }))
    .filter(({ last }) => last && daysSince(last) >= 14)
    .sort((a, b) => (a.last! < b.last! ? -1 : 1))
    .slice(0, 3)
    .forEach(({ c, last }) =>
      out.push({
        key: `quiet-${c.id}`,
        kind: "quiet",
        before: "You have not spoken to",
        name: fullName(c),
        after: `in ${daysSince(last!)} days`,
        contactId: c.id,
      }),
    );

  // 2. The oldest late promise.
  const oldest = [...latePromises]
    .filter((p) => p.due_date)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1))[0];
  if (oldest) {
    const late = Math.max(1, daysSince(oldest.due_date!));
    out.push({
      key: `late-${oldest.id}`,
      kind: "late",
      before: oldest.contact_name ? "Your promise to" : "Your oldest promise",
      name: oldest.contact_name ?? null,
      after: `is ${late} days late: ${oldest.text}`,
      contactId: oldest.contact_id,
      link: oldest.meeting_id != null ? `/meetings/${oldest.meeting_id}/show` : "/action-items",
    });
  }

  // 3. Open deals where no call ever discussed a price.
  const pricedCompanies = new Set(
    meetings.filter((m) => m.price_discussed && m.company_id != null).map((m) => String(m.company_id)),
  );
  const pricedDeals = new Set(
    meetings.filter((m) => m.price_discussed && m.deal_id != null).map((m) => String(m.deal_id)),
  );
  const byId = new Map(contacts.map((c) => [String(c.id), c]));
  deals
    .filter((d) => !["won", "lost"].includes(d.stage) && !d.archived_at)
    .filter(
      (d) =>
        !pricedDeals.has(String(d.id)) &&
        !(d.company_id != null && pricedCompanies.has(String(d.company_id))) &&
        !d.amount,
    )
    .slice(0, 2)
    .forEach((d) => {
      const person = d.contact_ids?.length ? byId.get(String(d.contact_ids[0])) : undefined;
      out.push({
        key: `price-${d.id}`,
        kind: "no_price",
        before: person ? "" : `No budget yet on ${d.name}.`,
        name: person ? fullName(person) : null,
        after: person ? `never shared a budget for ${d.name}` : "",
        contactId: person?.id ?? null,
        link: `/deals/${d.id}/show`,
      });
    });

  // 4. Strongest tie this month: most calls in the last 30 days.
  const counts = new Map<string, number>();
  meetings
    .filter((m) => m.status !== "scheduled" && m.started_at && daysSince(m.started_at) <= 30 && daysSince(m.started_at) >= 0)
    .forEach((m) => {
      const ids = new Set(
        (m.participants ?? []).map((p) => p.contact_id).filter((id) => id != null).map(String),
      );
      ids.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    });
  const [topId, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  const top = topId ? byId.get(topId) : undefined;
  if (top && topCount && topCount >= 2) {
    out.push({
      key: `strong-${top.id}`,
      kind: "strongest",
      before: `${topCount} calls with`,
      name: fullName(top),
      after: "in 30 days: your strongest relationship this month",
      contactId: top.id,
    });
  }

  return out;
};
