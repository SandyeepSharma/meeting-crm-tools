// Data behind the Ask screen: things you can @mention and suggested questions written from
// your own data (names come from the CRM, so the demo dataset gets its own suggestions).
import type { Identifier } from "ra-core";
import { useGetList } from "ra-core";
import { useMemo } from "react";

import type { Company, Contact, PromiseRow } from "../../types";
import type { Folder, MeetingListItem, PriceMention } from "../types";

export type MentionKind = "contact" | "company" | "meeting";

export type MentionItem = {
  kind: MentionKind;
  id: Identifier;
  label: string;
  sub?: string | null;
  date?: string | null;
};

export const contactLabel = (c: Pick<Contact, "first_name" | "last_name">) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Unnamed";

export const useAskData = () => {
  const { data: contacts } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "last_seen", order: "DESC" },
  });
  const { data: companies } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "name", order: "ASC" },
  });
  const { data: meetings } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "started_at", order: "DESC" },
  });
  const { data: folders } = useGetList<Folder>("folders", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
  });
  const { data: promises } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "due_date", order: "ASC" },
    filter: { status: "open" },
  });
  const { data: prices } = useGetList<PriceMention>("price_mentions", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
  });

  const mentionables = useMemo<MentionItem[]>(() => {
    const items: MentionItem[] = [];
    for (const c of contacts ?? [])
      items.push({
        kind: "contact",
        id: c.id,
        label: contactLabel(c),
        sub: c.company_name ?? c.title ?? null,
      });
    for (const c of companies ?? [])
      items.push({ kind: "company", id: c.id, label: c.name, sub: c.sector ?? null });
    for (const m of meetings ?? [])
      if (!m.is_private && m.status !== "scheduled")
        items.push({
          kind: "meeting",
          id: m.id,
          label: m.title,
          sub: m.company_name ?? null,
          date: m.started_at,
        });
    return items;
  }, [contacts, companies, meetings]);

  const suggestions = useMemo(() => {
    const out: string[] = [];
    // 1. The person you owe the most open promises to.
    const owed = new Map<string, { n: number; name: string }>();
    for (const p of promises ?? []) {
      if (p.direction !== "i_owe" || p.contact_id == null) continue;
      const k = String(p.contact_id);
      const c = (contacts ?? []).find((x) => String(x.id) === k);
      const name = c ? contactLabel(c) : (p.contact_name ?? "");
      if (!name) continue;
      owed.set(k, { n: (owed.get(k)?.n ?? 0) + 1, name });
    }
    const top = [...owed.values()].sort((a, b) => b.n - a.n)[0];
    if (top) out.push(`What have I promised ${top.name} that I have not done?`);
    // 2. Money.
    const kinds = new Set((prices ?? []).map((p) => p.kind));
    if (kinds.has("floor")) out.push("What price floors have I set across all deals?");
    else if (kinds.size) out.push("What prices have come up across my calls?");
    // 3. Hesitations.
    if ((meetings ?? []).some((m) => m.status === "ready"))
      out.push("Which clients worried about budget?");
    // 4. The company you have the most going on with.
    const weight = new Map<string, number>();
    for (const m of meetings ?? [])
      if (m.company_id != null && !m.is_private)
        weight.set(String(m.company_id), (weight.get(String(m.company_id)) ?? 0) + 2);
    for (const p of promises ?? [])
      if (p.company_id != null)
        weight.set(String(p.company_id), (weight.get(String(p.company_id)) ?? 0) + 1);
    const topCo = [...weight.entries()].sort((a, b) => b[1] - a[1])[0];
    const coName = topCo
      ? (companies ?? []).find((c) => String(c.id) === topCo[0])?.name
      : null;
    if (coName) out.push(`Summarise everything about ${coName} in 5 lines`);
    return out;
  }, [promises, contacts, prices, meetings, companies]);

  return {
    contacts: contacts ?? [],
    companies: companies ?? [],
    meetings: meetings ?? [],
    folders: folders ?? [],
    mentionables,
    suggestions,
  };
};
