// Scorecards joined to their meetings, plus member names. Used by Scorecards and Team.
import type { Identifier } from "ra-core";
import { useGetList } from "ra-core";
import { useMemo } from "react";

import type { Sale } from "../../types";
import type { MeetingListItem, Scorecard, ScorecardRubric } from "../types";
import { joinScored } from "./scoreUtils";

export const useScoredMeetings = () => {
  const { data: scorecards, isPending: p1 } = useGetList<Scorecard>("scorecards", {
    pagination: { page: 1, perPage: 2000 },
    sort: { field: "id", order: "DESC" },
  });
  const ids = (scorecards ?? []).map((s) => s.meeting_id);
  const { data: meetings, isPending: p2 } = useGetList<MeetingListItem>(
    "meetings",
    {
      pagination: { page: 1, perPage: 2000 },
      sort: { field: "started_at", order: "DESC" },
      filter: { "id@in": `(${ids.join(",")})` },
    },
    { enabled: ids.length > 0 },
  );
  const { data: sales } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "first_name", order: "ASC" },
  });
  const { data: rubrics } = useGetList<ScorecardRubric>("scorecard_rubrics", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
  });
  const rows = useMemo(
    () => joinScored(scorecards ?? [], meetings ?? []),
    [scorecards, meetings],
  );
  const nameOf = (id: Identifier | string | null | undefined) => {
    const s = (sales ?? []).find((x) => String(x.id) === String(id));
    return s ? `${s.first_name} ${s.last_name}`.trim() : "Unassigned";
  };
  return {
    rows,
    sales: sales ?? [],
    rubric: rubrics?.[0],
    rubrics: rubrics ?? [],
    nameOf,
    isPending: p1 || (ids.length > 0 && p2),
  };
};
