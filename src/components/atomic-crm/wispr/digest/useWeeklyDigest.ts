// Loads the rows the Weekly digest needs and runs the shared pure builder.
import { useGetList } from "ra-core";
import { useMemo } from "react";

import type { Contact, Deal, PromiseRow } from "../../types";
import type {
  Dossier,
  MeetingListItem,
  PriceMention,
  Scorecard,
} from "../types";
import { buildWeeklyDigest } from "./buildWeeklyDigest";

const ALL = { page: 1, perPage: 500 };
const SORT = { field: "id", order: "ASC" } as const;

export const useWeeklyDigest = (weekStart: string) => {
  const meetings = useGetList<MeetingListItem>("meetings", {
    pagination: ALL,
    sort: { field: "started_at", order: "DESC" },
  });
  const tasks = useGetList<PromiseRow>("promise_ledger", {
    pagination: ALL,
    sort: SORT,
  });
  const scorecards = useGetList<Scorecard>("scorecards", { pagination: ALL, sort: SORT });
  const prices = useGetList<PriceMention>("price_mentions", { pagination: ALL, sort: SORT });
  const deals = useGetList<Deal>("deals", { pagination: ALL, sort: SORT });
  const contacts = useGetList<Contact>("contacts", { pagination: ALL, sort: SORT });
  const dossiers = useGetList<Dossier>("dossiers", { pagination: ALL, sort: SORT });

  const isPending = meetings.isPending || tasks.isPending || contacts.isPending || deals.isPending;

  const content = useMemo(
    () =>
      isPending
        ? null
        : buildWeeklyDigest({
            weekStart,
            meetings: meetings.data ?? [],
            tasks: tasks.data ?? [],
            scorecards: scorecards.data ?? [],
            priceMentions: prices.data ?? [],
            deals: deals.data ?? [],
            contacts: contacts.data ?? [],
            dossiers: dossiers.data ?? [],
          }),
    [isPending, weekStart, meetings.data, tasks.data, scorecards.data, prices.data, deals.data, contacts.data, dossiers.data],
  );

  return {
    content,
    isPending,
    error: meetings.error ?? tasks.error ?? contacts.error ?? deals.error ?? null,
  };
};
