// Everything extracted from one meeting, loaded with plain table filters (works on Supabase
// and on the FakeRest demo).
import type { Identifier } from "ra-core";
import { useGetList } from "ra-core";
import type { Task } from "../../types";
import type {
  CrmChangeProposal,
  Meeting,
  MeetingDecision,
  MeetingListItem,
  MeetingParticipant,
  Scorecard,
  ScorecardMoment,
  UpsellOpportunity,
} from "../types";

const all = { page: 1, perPage: 500 };

export const useMeetingData = (meetingId: Identifier | undefined) => {
  const enabled = meetingId != null;
  const filter = { meeting_id: meetingId };
  const participants = useGetList<MeetingParticipant>(
    "meeting_participants",
    { pagination: all, sort: { field: "id", order: "ASC" }, filter },
    { enabled },
  );
  const decisions = useGetList<MeetingDecision>(
    "meeting_decisions",
    { pagination: all, sort: { field: "id", order: "ASC" }, filter },
    { enabled },
  );
  const tasks = useGetList<Task>(
    "tasks",
    { pagination: all, sort: { field: "id", order: "ASC" }, filter },
    { enabled },
  );
  const upsell = useGetList<UpsellOpportunity>(
    "upsell_opportunities",
    { pagination: all, sort: { field: "id", order: "ASC" }, filter },
    { enabled },
  );
  const scorecards = useGetList<Scorecard>(
    "scorecards",
    { pagination: { page: 1, perPage: 1 }, filter },
    { enabled },
  );
  const moments = useGetList<ScorecardMoment>(
    "scorecard_moments",
    { pagination: all, sort: { field: "t_sec", order: "ASC" }, filter },
    { enabled },
  );
  const proposals = useGetList<CrmChangeProposal>(
    "crm_change_proposals",
    { pagination: all, sort: { field: "id", order: "ASC" }, filter },
    { enabled },
  );
  return {
    participants: participants.data ?? [],
    decisions: decisions.data ?? [],
    tasks: tasks.data ?? [],
    upsell: upsell.data ?? [],
    scorecard: scorecards.data?.[0] ?? null,
    moments: moments.data ?? [],
    proposals: proposals.data ?? [],
    isPending:
      participants.isPending ||
      decisions.isPending ||
      tasks.isPending ||
      scorecards.isPending,
  };
};

export type MeetingData = ReturnType<typeof useMeetingData>;

/**
 * Earlier meetings with the same company or any of the same people, newest first.
 * Private meetings are left out.
 */
export const usePreviousMeetings = (
  meeting: Pick<Meeting, "id" | "started_at" | "company_id"> | undefined,
  contactIds: Identifier[],
) => {
  const { data: parts } = useGetList<MeetingParticipant>(
    "meeting_participants",
    {
      pagination: all,
      filter: { "contact_id@in": `(${contactIds.join(",")})` },
    },
    { enabled: contactIds.length > 0 },
  );
  const ids = [
    ...new Set((parts ?? []).map((p) => p.meeting_id).filter((x) => x !== meeting?.id)),
  ];
  const before = meeting?.started_at ?? new Date().toISOString();
  const byPeople = useGetList<MeetingListItem>(
    "meetings",
    {
      pagination: { page: 1, perPage: 20 },
      sort: { field: "started_at", order: "DESC" },
      filter: { "id@in": `(${ids.join(",")})`, "started_at@lt": before },
    },
    { enabled: meeting != null && ids.length > 0 },
  );
  const byCompany = useGetList<MeetingListItem>(
    "meetings",
    {
      pagination: { page: 1, perPage: 20 },
      sort: { field: "started_at", order: "DESC" },
      filter: { company_id: meeting?.company_id, "started_at@lt": before },
    },
    { enabled: meeting?.company_id != null },
  );
  const merged = new Map<Identifier, MeetingListItem>();
  [...(byPeople.data ?? []), ...(byCompany.data ?? [])].forEach((m) => {
    if (m.id !== meeting?.id && !m.is_private) merged.set(m.id, m);
  });
  return [...merged.values()].sort((a, b) =>
    (b.started_at ?? "").localeCompare(a.started_at ?? ""),
  );
};

/** Name of the person on the other side of the call, for "You will..." sentences. */
export const participantName = (
  parts: MeetingParticipant[],
  contactId: Identifier | null | undefined,
) => parts.find((p) => p.contact_id === contactId)?.display_name ?? null;
