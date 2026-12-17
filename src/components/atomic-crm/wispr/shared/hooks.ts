// Data hooks shared by many screens. They only use plain table filters so they work the same
// on Supabase and on the FakeRest demo.
import type { Identifier } from "ra-core";
import { useGetList, useGetMany } from "ra-core";
import type { MeetingListItem, MeetingParticipant } from "../types";

/** Meetings a contact took part in, newest first. */
export const useContactMeetings = (
  contactId: Identifier | null | undefined,
  limit = 50,
) => {
  const { data: parts, isPending: p1 } = useGetList<MeetingParticipant>(
    "meeting_participants",
    {
      pagination: { page: 1, perPage: 500 },
      filter: { contact_id: contactId },
    },
    { enabled: contactId != null },
  );
  const ids = [...new Set((parts ?? []).map((p) => p.meeting_id))];
  const { data: meetings, isPending: p2 } = useGetList<MeetingListItem>(
    "meetings",
    {
      pagination: { page: 1, perPage: limit },
      sort: { field: "started_at", order: "DESC" },
      filter: { "id@in": `(${ids.join(",")})` },
    },
    { enabled: ids.length > 0 },
  );
  return {
    data: ids.length ? (meetings ?? []).filter((m) => !m.is_private) : [],
    isPending: p1 || (ids.length > 0 && p2),
  };
};

/** Participants of one meeting. */
export const useMeetingParticipants = (meetingId: Identifier | undefined) =>
  useGetList<MeetingParticipant>(
    "meeting_participants",
    {
      pagination: { page: 1, perPage: 100 },
      sort: { field: "id", order: "ASC" },
      filter: { meeting_id: meetingId },
    },
    { enabled: meetingId != null },
  );

export const useContactsByIds = (ids: Identifier[]) =>
  useGetMany("contacts", { ids }, { enabled: ids.length > 0 });
