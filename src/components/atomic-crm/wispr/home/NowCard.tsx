// NOW: the next (or current) call as a large card (PRD 7.1).
import { useGetList } from "ra-core";
import { Building2, Clock, FileText } from "lucide-react";
import { Link } from "react-router";

import type { PromiseRow } from "../../types";
import type { Dossier, MeetingListItem } from "../types";
import { minutesUntil, shortDate, timeOfDay } from "../shared/dates";
import { startsIn } from "./startsIn";
import { DueBadge } from "../shared/ui";
import { PersonChip } from "../actionItems/PromiseBits";

const whenLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const day =
    d.toDateString() === today.toDateString()
      ? "Today"
      : d.toDateString() === tomorrow.toDateString()
        ? "Tomorrow"
        : shortDate(iso);
  return `${day}, ${timeOfDay(iso)}`;
};

export const NowCard = ({
  meeting,
  dossier,
  pastMeetings,
}: {
  meeting: MeetingListItem;
  dossier: Dossier | null;
  pastMeetings: MeetingListItem[];
}) => {
  const people = (meeting.participants ?? []).filter((p) => p.contact_id != null);
  const contactIds = people.map((p) => p.contact_id);
  const { data: promises } = useGetList<PromiseRow>(
    "promise_ledger",
    {
      pagination: { page: 1, perPage: 3 },
      sort: { field: "due_date", order: "ASC" },
      filter: { status: "open", "contact_id@in": `(${contactIds.join(",")})` },
    },
    { enabled: contactIds.length > 0 },
  );
  const idSet = new Set(contactIds.map(String));
  const lastCall = pastMeetings.find(
    (m) =>
      m.id !== meeting.id &&
      m.status !== "scheduled" &&
      (m.participants ?? []).some((p) => p.contact_id != null && idSet.has(String(p.contact_id))),
  );
  const oneLiner =
    dossier?.content?.last_call_one_liner ?? lastCall?.summary_en?.one_liner ?? null;
  const live = (minutesUntil(meeting.started_at) ?? 1) <= 0;

  return (
    <div className="rise-in rounded-[14px] border border-hairline bg-surface p-4 shadow-soft md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/meetings/${meeting.id}/show`}
            className="section-title block text-ink no-underline hover:underline"
          >
            {meeting.title}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-3">
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {meeting.started_at && whenLabel(meeting.started_at)}
              <span className={live ? "font-semibold text-good" : "text-ink-2"}>
                {live ? "Happening now" : startsIn(meeting.started_at)}
              </span>
            </span>
            {meeting.company_name && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="size-3.5" />
                {meeting.company_name}
              </span>
            )}
          </div>
        </div>
        <Link
          to={`/meetings/${meeting.id}/show?tab=prep`}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-page no-underline hover:opacity-90 md:h-8"
        >
          <FileText className="size-3.5" />
          Prep
        </Link>
      </div>

      {people.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          {people.map((p) => (
            <PersonChip key={p.id} contactId={p.contact_id} name={p.name} className="h-8 md:h-auto" />
          ))}
        </div>
      )}

      {oneLiner && (
        <p className="mt-3 border-l-2 border-hairline pl-3 text-[13px] leading-relaxed text-ink-2">
          <span className="text-ink-3">Last call: </span>
          {oneLiner}
        </p>
      )}

      {promises && promises.length > 0 && (
        <div className="mt-4">
          <div className="eyebrow mb-1.5">Open promises with them</div>
          <ul className="flex flex-col gap-1">
            {promises.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 text-ink-2">{p.text}</span>
                <DueBadge due={p.due_date} status={p.status} className="shrink-0" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
