// Loads the rows the Daily brief needs and runs the shared pure builder.
import { useGetIdentity, useGetList } from "ra-core";
import { useCallback, useMemo } from "react";

import type { Contact, Deal, PromiseRow } from "../../types";
import type { Dossier, MeetingListItem } from "../types";
import { useWorkspaceMode } from "../layout/useWorkspaceMode";
import { buildDailyBrief } from "./buildDailyBrief";

const ALL = { page: 1, perPage: 500 };

export const useDailyBrief = () => {
  const mode = useWorkspaceMode();
  const { identity } = useGetIdentity();
  // Personal mode keeps my promises plus what others owe me; Team mode keeps everything.
  const myId = identity?.id;
  const mine = useCallback(
    (t: PromiseRow) =>
    mode === "team" ||
    myId == null ||
    t.direction === "they_owe" ||
    t.owner_sales_id == null ||
    String(t.owner_sales_id) === String(myId),
    [mode, myId],
  );
  // Stable for the life of the screen so query keys do not change on every render.
  const since = useMemo(() => new Date(Date.now() - 86400000).toISOString(), []);

  const open = useGetList<PromiseRow>("promise_ledger", {
    pagination: ALL,
    sort: { field: "due_date", order: "ASC" },
    filter: { status: "open" },
  });
  const done = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "done_date", order: "DESC" },
    filter: { status: "done", "done_date@gte": since },
  });
  const meetings = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "started_at", order: "DESC" },
  });
  const contacts = useGetList<Contact>("contacts", {
    pagination: ALL,
    sort: { field: "id", order: "ASC" },
  });
  const deals = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
  });
  const meetingIds = (meetings.data ?? []).map((m) => m.id);
  const dossiers = useGetList<Dossier>(
    "dossiers",
    {
      pagination: { page: 1, perPage: 200 },
      sort: { field: "id", order: "ASC" },
      filter: { "meeting_id@in": `(${meetingIds.join(",")})` },
    },
    { enabled: meetingIds.length > 0 },
  );

  const isPending =
    open.isPending || meetings.isPending || contacts.isPending || deals.isPending;

  const content = useMemo(
    () =>
      isPending
        ? null
        : buildDailyBrief({
            now: new Date(),
            tasks: [...(open.data ?? []), ...(done.data ?? [])].filter(mine),
            meetings: meetings.data ?? [],
            dossiers: dossiers.data ?? [],
            contacts: contacts.data ?? [],
            deals: deals.data ?? [],
          }),
    [isPending, mine, open.data, done.data, meetings.data, dossiers.data, contacts.data, deals.data],
  );

  return {
    content,
    isPending,
    error: open.error ?? meetings.error ?? contacts.error ?? deals.error ?? null,
  };
};
