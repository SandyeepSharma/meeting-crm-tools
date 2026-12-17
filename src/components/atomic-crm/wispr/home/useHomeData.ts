// Every list Home needs, loaded once. Filters use real table columns so they also work in the demo.
import { useGetList } from "ra-core";
import { useMemo } from "react";

import type { Contact, Deal, PromiseRow } from "../../types";
import type { Dossier, ExtractedEvent, MeetingListItem } from "../types";
import { todayIso } from "../shared/dates";
import { localDay } from "../brief/buildDailyBrief";
import { useOwnerFilter } from "../layout/useWorkspaceMode";

export const useHomeData = () => {
  const today = todayIso();
  const tomorrow = todayIso(1);
  const owner = useOwnerFilter();

  // Same filter as the sidebar badge, so the chip and the badge always agree (PRD 7.1 acceptance).
  const late = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "due_date", order: "ASC" },
    filter: { direction: "i_owe", status: "open", "due_date@lt": today, ...owner },
  });
  const dueToday = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "due_date", order: "ASC" },
    // They-owe items are not on my plate (T21): they show under "waiting on them".
    filter: {
      status: "open",
      "direction@neq": "they_owe",
      "due_date@gte": today,
      "due_date@lt": tomorrow,
      ...owner,
    },
  });
  const theyOwe = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "due_date", order: "ASC" },
    filter: { direction: "they_owe", status: "open" },
  });
  const meetings = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "started_at", order: "DESC" },
  });
  const contacts = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "id", order: "ASC" },
  });
  const deals = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
  });
  const events = useGetList<ExtractedEvent>("extracted_events", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
    filter: { event_date: today },
  });

  const all = meetings.data ?? [];
  const now = Date.now();

  const upcoming = useMemo(
    () =>
      all
        .filter((m) => {
          if (m.status !== "scheduled" || !m.started_at) return false;
          const start = new Date(m.started_at).getTime();
          const end = start + (m.duration_min ?? 60) * 60000;
          return end >= now;
        })
        .sort((a, b) => (a.started_at! < b.started_at! ? -1 : 1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  const next = upcoming[0] ?? null;

  const dossier = useGetList<Dossier>(
    "dossiers",
    {
      pagination: { page: 1, perPage: 1 },
      sort: { field: "id", order: "ASC" },
      filter: { meeting_id: next?.id },
    },
    { enabled: next != null },
  );

  const processed = all.filter((m) => m.status !== "scheduled" && m.started_at);
  const processedToday = processed.filter((m) => localDay(m.started_at!) === today);
  // "Yesterday": the most recent day before today that has processed calls.
  const lastDay = processed
    .map((m) => localDay(m.started_at!))
    .filter((d) => d < today)
    .sort()
    .at(-1);
  const yesterday = lastDay
    ? processed.filter((m) => localDay(m.started_at!) === lastDay)
    : [];

  return {
    today,
    late,
    dueToday,
    theyOwe,
    meetings,
    contacts,
    deals,
    events,
    upcoming,
    next,
    nextDossier: dossier.data?.[0] ?? null,
    processedToday,
    yesterday,
    lastDay: lastDay ?? null,
  };
};
