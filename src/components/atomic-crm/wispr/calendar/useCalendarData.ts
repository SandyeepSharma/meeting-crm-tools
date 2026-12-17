// Everything the calendar draws, loaded with plain list calls (works on Supabase and FakeRest).
import { useGetList } from "ra-core";

import type {
  Company,
  Contact,
  Dossier,
  ExtractedEvent,
  MeetingListItem,
  PromiseRow,
  Sale,
} from "../../types";

const all = { page: 1, perPage: 1000 };

export const useCalendarData = () => {
  const meetings = useGetList<MeetingListItem>("meetings", {
    pagination: all,
    sort: { field: "started_at", order: "DESC" },
  });
  const dossiers = useGetList<Dossier>("dossiers", {
    pagination: all,
    sort: { field: "id", order: "ASC" },
  });
  const contacts = useFollowUpContacts();
  const promises = useGetList<PromiseRow>("promise_ledger", {
    pagination: all,
    sort: { field: "due_date", order: "ASC" },
    filter: { "status@in": "(open,ready_for_review,snoozed)" },
  });
  const extracted = useGetList<ExtractedEvent>("extracted_events", {
    pagination: all,
    sort: { field: "event_date", order: "ASC" },
  });
  return {
    meetings: meetings.data ?? [],
    dossiers: dossiers.data ?? [],
    contacts: contacts.data ?? [],
    promises: promises.data ?? [],
    extracted: extracted.data ?? [],
    isPending: meetings.isPending || contacts.isPending,
  };
};

export const useFollowUpContacts = () =>
  useGetList<Contact>("contacts", {
    pagination: all,
    sort: { field: "next_follow_up", order: "ASC" },
  });

export const useFilterChoices = () => {
  const sales = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "first_name", order: "ASC" },
  });
  const companies = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "name", order: "ASC" },
  });
  return { sales: sales.data ?? [], companies: companies.data ?? [] };
};
