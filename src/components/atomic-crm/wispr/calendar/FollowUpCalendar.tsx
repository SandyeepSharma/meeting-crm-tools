// "Follow-up calendar" (PRD 7.8 second view, the user's Notion view): each day lists the people whose
// next follow-up is that day. Drag a person to another day to reschedule (writes
// contacts.next_follow_up). Phones get a grouped list with a date picker instead of drag.
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventContentArg, EventDropArg } from "@fullcalendar/core";
import type { Identifier } from "ra-core";
import { useNotify, useUpdate } from "ra-core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import type { Contact } from "../../types";
import { Avatarish, EmptyState, StatusChip } from "../shared/ui";
import { shortDate, todayIso } from "../shared/dates";
import { useRightPane } from "../layout/RightPaneContext";
import { contactName, groupFollowUps } from "./buildEvents";
import { useFollowUpContacts } from "./useCalendarData";
import "./calendar.css";

const sameId = (a: Identifier | null | undefined, b: Identifier | null | undefined) =>
  a != null && b != null && String(a) === String(b);

export const useRescheduleFollowUp = () => {
  const [update] = useUpdate<Contact>();
  const notify = useNotify();
  return (contact: Contact, day: string | null, onError?: () => void) =>
    update(
      "contacts",
      {
        id: contact.id,
        data: { next_follow_up: day },
        previousData: contact,
      },
      {
        mutationMode: "optimistic",
        onSuccess: () =>
          notify(
            day
              ? `${contactName(contact)}: follow up ${shortDate(day)}`
              : `${contactName(contact)}: follow-up cleared`,
          ),
        onError: () => {
          onError?.();
          notify("Could not move the follow-up", { type: "error" });
        },
      },
    );
};

export const FollowUpCalendar = ({
  salesId,
  companyId,
  contacts: given,
}: {
  salesId?: Identifier | null;
  companyId?: Identifier | null;
  /** Pass the already filtered People list; otherwise every contact is loaded. */
  contacts?: Contact[];
}) => {
  const isMobile = useIsMobile();
  const { data: loaded = [], isPending } = useFollowUpContacts();
  const source = given ?? loaded;
  const contacts = useMemo(
    () =>
      source.filter(
        (c) =>
          c.next_follow_up &&
          (salesId == null || sameId(c.sales_id, salesId)) &&
          (companyId == null || sameId(c.company_id, companyId)),
      ),
    [source, salesId, companyId],
  );
  const reschedule = useRescheduleFollowUp();
  const today = todayIso();
  const overdue = contacts.filter((c) => c.next_follow_up!.slice(0, 10) < today);

  if (!given && isPending) {
    return <div className="h-[560px] rounded-[14px] bg-hover shimmer" />;
  }
  if (contacts.length === 0) {
    return (
      <EmptyState
        title="No follow-ups planned"
        body="Set a next follow-up date on a person, or accept one proposed from a call, and it shows up here."
      />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {overdue.length > 0 && <OverdueStrip contacts={overdue} />}
      {isMobile ? (
        <FollowUpAgenda contacts={contacts} reschedule={reschedule} />
      ) : (
        <FollowUpMonth contacts={contacts} reschedule={reschedule} />
      )}
    </div>
  );
};

const OverdueStrip = ({ contacts }: { contacts: Contact[] }) => {
  const { openContact } = useRightPane();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-hairline bg-surface px-3 py-2">
      <span className="text-[12px] font-semibold text-brand-red">
        {contacts.length} overdue
      </span>
      {contacts.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => openContact(c.id)}
          title={c.next_follow_up_note ?? undefined}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-brand-red bg-brand-red-soft px-2 text-[12px] text-brand-red max-md:h-9"
        >
          <Avatarish name={contactName(c)} size={16} />
          {contactName(c)}
          <span className="num opacity-70">{shortDate(c.next_follow_up)}</span>
        </button>
      ))}
    </div>
  );
};

type Reschedule = ReturnType<typeof useRescheduleFollowUp>;

const FollowUpMonth = ({
  contacts,
  reschedule,
}: {
  contacts: Contact[];
  reschedule: Reschedule;
}) => {
  const ref = useRef<FullCalendar>(null);
  const [title, setTitle] = useState("");
  const { openContact } = useRightPane();
  const today = todayIso();
  const byId = useMemo(
    () => new Map(contacts.map((c) => [String(c.id), c])),
    [contacts],
  );
  const events = useMemo(
    () =>
      contacts.map((c) => ({
        id: String(c.id),
        title: contactName(c),
        start: c.next_follow_up!.slice(0, 10),
        allDay: true,
        classNames: [
          "ev-person",
          c.next_follow_up!.slice(0, 10) < today ? "is-overdue" : "",
        ],
        extendedProps: { contact: c },
      })),
    [contacts, today],
  );
  const onDrop = (info: EventDropArg) => {
    const c = byId.get(info.event.id);
    if (!c) return info.revert();
    reschedule(c, info.event.startStr.slice(0, 10), info.revert);
  };
  const api = () => ref.current?.getApi();
  return (
    <div className="wispr-cal flex flex-col gap-3">
      <MonthNav
        title={title}
        onPrev={() => api()?.prev()}
        onNext={() => api()?.next()}
        onToday={() => api()?.today()}
        hint="Drag a person to another day to reschedule"
      />
      <FullCalendar
        ref={ref}
        plugins={[dayGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        headerToolbar={false}
        firstDay={1}
        height="auto"
        fixedWeekCount={false}
        dayMaxEvents={false}
        editable
        eventDurationEditable={false}
        events={events}
        datesSet={(arg) => setTitle(arg.view.title)}
        eventDrop={onDrop}
        eventClick={(info) => {
          info.jsEvent.preventDefault();
          openContact(info.event.id);
        }}
        eventContent={(arg: EventContentArg) => {
          const c = arg.event.extendedProps.contact as Contact;
          return (
            <span
              className="flex min-w-0 items-center gap-1.5 px-0.5"
              title={c.next_follow_up_note ? `${contactName(c)}: ${c.next_follow_up_note}` : undefined}
            >
              <Avatarish name={contactName(c)} size={16} />
              <span className="truncate text-[12px] font-medium">
                {arg.event.title}
              </span>
            </span>
          );
        }}
      />
    </div>
  );
};

export const MonthNav = ({
  title,
  onPrev,
  onNext,
  onToday,
  hint,
  right,
}: {
  title: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  hint?: string;
  right?: React.ReactNode;
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <button
      type="button"
      onClick={onToday}
      className="h-8 rounded-[8px] border border-border bg-surface px-3 text-[13px] font-medium text-ink hover:bg-hover max-md:h-11"
    >
      Today
    </button>
    <div className="flex items-center">
      <button
        type="button"
        aria-label="Previous"
        onClick={onPrev}
        className="grid size-8 place-items-center rounded-[8px] text-ink-2 hover:bg-hover max-md:size-11"
      >
        <ChevronLeft className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Next"
        onClick={onNext}
        className="grid size-8 place-items-center rounded-[8px] text-ink-2 hover:bg-hover max-md:size-11"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
    <div className="section-title text-ink">{title}</div>
    {hint && <div className="ml-1 text-[12px] text-ink-3 max-md:hidden">{hint}</div>}
    {right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}
  </div>
);

const FollowUpAgenda = ({
  contacts,
  reschedule,
}: {
  contacts: Contact[];
  reschedule: Reschedule;
}) => {
  const groups = groupFollowUps(contacts);
  const today = todayIso();
  return (
    <div className="flex flex-col gap-4">
      {groups.map(([day, people]) => (
        <div key={day}>
          <div
            className={cn(
              "eyebrow mb-1.5",
              day < today && "text-brand-red",
            )}
          >
            {day === today ? "Today" : new Date(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
          </div>
          <div className="flex flex-col divide-y divide-hairline rounded-[14px] border border-hairline bg-surface">
            {people.map((c) => (
              <div key={c.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <Avatarish name={contactName(c)} size={32} />
                <Link
                  to={`/contacts/${c.id}/show`}
                  className="min-w-0 flex-1 no-underline"
                >
                  <div className="truncate text-[14px] font-medium text-ink">
                    {contactName(c)}
                  </div>
                  <div className="truncate text-[12px] text-ink-3">
                    {c.next_follow_up_note ?? c.company_name ?? c.title}
                  </div>
                </Link>
                <StatusChip status={c.status} />
                <input
                  type="date"
                  aria-label={`Move ${contactName(c)} to another day`}
                  value={day}
                  onChange={(e) => e.target.value && reschedule(c, e.target.value)}
                  className="h-11 w-[132px] rounded-[8px] border border-border bg-surface px-2 text-[16px] text-ink"
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
