import type { Identifier } from "ra-core";
import { useGetOne } from "ra-core";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";

import type { Meeting } from "../types";
import { shortDate, timeOfDay } from "./dates";
import { SectionLabel } from "./ui";

export const MeetingCard = ({ meetingId }: { meetingId: Identifier }) => {
  const { data: m, isPending } = useGetOne<Meeting>("meetings", { id: meetingId });
  if (isPending || !m) return <Skeleton className="m-5 h-24" />;
  return (
    <div className="flex flex-col gap-4 p-5">
      <Link to={`/meetings/${m.id}/show`} className="section-title text-ink no-underline hover:underline">
        {m.title}
      </Link>
      <div className="text-[12px] text-ink-3">
        {shortDate(m.started_at)} at {timeOfDay(m.started_at)}
        {m.duration_min ? `, ${m.duration_min} min` : ""}
      </div>
      {m.summary_en?.one_liner && (
        <div>
          <SectionLabel>In one line</SectionLabel>
          <p className="text-[13px] text-ink-2">{m.summary_en.one_liner}</p>
        </div>
      )}
    </div>
  );
};
