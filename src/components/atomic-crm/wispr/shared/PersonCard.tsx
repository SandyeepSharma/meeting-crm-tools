// Mesh-style person card for the right pane (PRD 7.1 right pane, 7.9).
import type { Identifier } from "ra-core";
import { RecordContextProvider, useGetList, useGetOne } from "ra-core";
import { Link } from "react-router";
import { MapPin } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

import { ArchivePerson, NextFollowUp } from "../../contacts/ContactWispr";
import type { Contact, PromiseRow, Relationship } from "../../types";
import { relativeTime, shortDate } from "./dates";
import { useContactMeetings } from "./hooks";
import {
  Avatarish,
  DueBadge,
  SectionLabel,
  StatusChip,
  StrengthSignal,
  strengthLabel,
} from "./ui";

export const PersonCard = ({ contactId }: { contactId: Identifier }) => {
  const { data: contact, isPending } = useGetOne<Contact>("contacts", {
    id: contactId,
  });
  const { data: promises } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 8 },
    sort: { field: "due_date", order: "ASC" },
    filter: { status: "open", contact_id: contactId },
  });
  const { data: allMeetings } = useContactMeetings(contactId, 5);
  const meetings = allMeetings.slice(0, 5);
  const { data: rels } = useGetList<Relationship>("relationships", {
    pagination: { page: 1, perPage: 20 },
    filter: { "to_contact_id@eq": contactId },
  });
  if (isPending || !contact) {
    return (
      <div className="space-y-3 p-5">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
    );
  }
  const name = `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim();
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-2">
        <Avatarish name={name} size={56} />
        <Link
          to={`/contacts/${contact.id}/show`}
          className="section-title text-ink no-underline hover:underline"
        >
          {name}
        </Link>
        <div className="text-[13px] text-ink-2">
          {[contact.title, contact.company_name].filter(Boolean).join(" at ")}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
          {contact.city && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" />
              {contact.city}
            </span>
          )}
          <StatusChip status={contact.status} />
          <StrengthSignal strength={contact.network_strength} withLabel />
        </div>
      </div>

      <div className="rounded-xl bg-hover px-3 py-2.5 text-[12.5px] text-ink-2">
        {contact.nb_meetings
          ? `You've met ${contact.first_name} ${contact.nb_meetings} time${contact.nb_meetings === 1 ? "" : "s"}, most recently ${shortDate(contact.last_meeting_at)}.`
          : "No recorded meetings yet."}{" "}
        Network strength {strengthLabel(contact.network_strength).toLowerCase()}.
      </div>

      {promises && promises.length > 0 && (
        <div>
          <SectionLabel>Open promises</SectionLabel>
          <ul className="flex flex-col gap-1.5">
            {promises.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-2 text-[13px]">
                <span className="text-ink-2">{p.text}</span>
                <DueBadge due={p.due_date} status={p.status} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {meetings && meetings.length > 0 && (
        <div>
          <SectionLabel>Timeline</SectionLabel>
          <ul className="flex flex-col gap-2">
            {meetings.map((m: any) => (
              <li key={m.id}>
                <Link
                  to={`/meetings/${m.id}/show`}
                  className="block rounded-lg px-2 py-1.5 no-underline hover:bg-hover"
                >
                  <div className="text-[13px] font-medium text-ink">{m.title}</div>
                  <div className="text-[12px] text-ink-3">
                    {shortDate(m.started_at)}
                    {m.summary_en?.one_liner ? `. ${m.summary_en.one_liner}` : ""}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rels && rels.length > 0 && (
        <div>
          <SectionLabel>How you know them</SectionLabel>
          <ul className="text-[13px] text-ink-2">
            {rels.map((r) => (
              <li key={r.id}>{r.evidence_quote ?? r.kind.replace("_", " ")}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <SectionLabel>Properties</SectionLabel>
        <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[12.5px]">
          <dt className="text-ink-3">Relationship</dt>
          <dd className="text-ink-2">{contact.relationship_type ?? "Not set"}</dd>
          <dt className="text-ink-3">Last seen</dt>
          <dd className="text-ink-2">{relativeTime(contact.last_seen)}</dd>
          <dt className="text-ink-3">Source</dt>
          <dd className="text-ink-2">Wispr Flow meetings</dd>
        </dl>
      </div>

      <RecordContextProvider value={contact}>
        <div>
          <SectionLabel>Next follow-up</SectionLabel>
          <NextFollowUp contact={contact} />
        </div>
        <div>
          <SectionLabel>Archive</SectionLabel>
          <ArchivePerson contact={contact} />
        </div>
      </RecordContextProvider>
    </div>
  );
};
