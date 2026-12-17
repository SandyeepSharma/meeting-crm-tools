// The main calendar (PRD 7.8): Month, Week, Day and Agenda over recorded calls, scheduled calls,
// follow-ups, promise due dates and dates pulled out of calls.
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventContentArg, EventDropArg } from "@fullcalendar/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useIsMobile } from "@/hooks/use-mobile";

import type { Contact } from "../../types";
import { useRightPane } from "../layout/RightPaneContext";
import type { CalendarEvent, CalendarFilters } from "./buildEvents";
import { buildCalendarEvents, kindOrder } from "./buildEvents";
import { Segmented } from "./controls";
import { MonthNav, useRescheduleFollowUp } from "./FollowUpCalendar";
import { useCalendarData } from "./useCalendarData";
import "./calendar.css";

type ViewKey = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listMonth";

const viewOptions: { value: ViewKey; label: string }[] = [
  { value: "dayGridMonth", label: "Month" },
  { value: "timeGridWeek", label: "Week" },
  { value: "timeGridDay", label: "Day" },
  { value: "listMonth", label: "Agenda" },
];

export const CalendarView = ({ filters }: { filters: CalendarFilters }) => {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { openContact } = useRightPane();
  const data = useCalendarData();
  const reschedule = useRescheduleFollowUp();
  const ref = useRef<FullCalendar>(null);
  const [title, setTitle] = useState("");
  const [view, setView] = useState<ViewKey>(
    isMobile ? "listMonth" : "dayGridMonth",
  );

  const events = useMemo(
    () =>
      buildCalendarEvents({ ...data, filters }).map((e) => ({
        id: e.id,
        title: e.title,
        start: e.start,
        end: e.end,
        allDay: e.allDay,
        editable: e.kind === "follow_up",
        display: e.kind === "promise" ? "list-item" : "block",
        classNames: [`ev-${e.kind}`],
        extendedProps: { ev: e, order: kindOrder[e.kind] },
      })),
    [data, filters],
  );

  const api = () => ref.current?.getApi();
  const changeView = (v: ViewKey) => {
    setView(v);
    api()?.changeView(v);
  };

  // Phones open on the agenda list (PRD 7.8); useIsMobile settles after the first render.
  useEffect(() => {
    if (!isMobile) return;
    setView("listMonth");
    ref.current?.getApi().changeView("listMonth");
  }, [isMobile]);

  const onDrop = (info: EventDropArg) => {
    const ev = info.event.extendedProps.ev as CalendarEvent;
    const contact = data.contacts.find(
      (c: Contact) => String(c.id) === String(ev.contactId),
    );
    if (ev.kind !== "follow_up" || !contact) return info.revert();
    reschedule(contact, info.event.startStr.slice(0, 10), info.revert);
  };

  return (
    <div className="wispr-cal flex flex-col gap-3">
      <MonthNav
        title={title}
        onPrev={() => api()?.prev()}
        onNext={() => api()?.next()}
        onToday={() => api()?.today()}
        right={
          <Segmented
            size="sm"
            value={view}
            onChange={changeView}
            options={isMobile ? viewOptions.filter((o) => o.value !== "timeGridWeek") : viewOptions}
          />
        }
      />
      {data.isPending ? (
        <div className="h-[620px] rounded-[14px] bg-hover shimmer" />
      ) : (
        <FullCalendar
          ref={ref}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView={view}
          headerToolbar={false}
          firstDay={1}
          height={view === "dayGridMonth" || view === "listMonth" ? "auto" : 700}
          fixedWeekCount={false}
          dayMaxEvents={4}
          eventOrder="order,start,title"
          nowIndicator
          scrollTime="08:00:00"
          allDaySlot
          allDayText="All day"
          eventDurationEditable={false}
          eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          noEventsText="Nothing on the calendar for this period"
          events={events}
          datesSet={(arg) => setTitle(arg.view.title)}
          eventDrop={onDrop}
          eventClick={(info) => {
            info.jsEvent.preventDefault();
            const ev = info.event.extendedProps.ev as CalendarEvent;
            if (ev.kind === "follow_up" && ev.contactId != null) {
              if (isMobile) navigate(`/contacts/${ev.contactId}/show`);
              else openContact(ev.contactId);
              return;
            }
            if (ev.link) navigate(ev.link);
          }}
          eventContent={(arg) => <EventChip arg={arg} />}
        />
      )}
    </div>
  );
};

const EventChip = ({ arg }: { arg: EventContentArg }) => {
  const ev = arg.event.extendedProps.ev as CalendarEvent;
  const isList = arg.view.type.startsWith("list");
  const time = !arg.event.allDay && !isList ? arg.timeText : "";
  if (isList) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <KindMark kind={ev.kind} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-ink">{ev.title}</span>
          {ev.sub && <span className="block truncate text-[12px] text-ink-3">{ev.sub}</span>}
        </span>
        {ev.prepReady && <PrepPill />}
      </span>
    );
  }
  if (ev.kind === "promise") {
    return (
      <span
        className="flex min-w-0 items-center gap-1 px-0.5 text-[11.5px] text-ink-2"
        title={`${ev.sub ?? ""}: ${ev.title}`}
      >
        <span
          className={`size-1.5 shrink-0 rounded-full ${ev.late ? "bg-brand-red" : "bg-ink-3"}`}
          aria-hidden
        />
        <span className="truncate">{ev.title}</span>
      </span>
    );
  }
  return (
    <span
      className="flex min-w-0 items-center gap-1 overflow-hidden px-1 py-px"
      title={[ev.title, ev.sub].filter(Boolean).join(", ")}
    >
      {time && <span className="num shrink-0 opacity-80">{time}</span>}
      <span className="truncate font-medium">{ev.title}</span>
      {ev.prepReady && <PrepPill />}
    </span>
  );
};

const PrepPill = () => (
  <span className="ml-auto shrink-0 rounded-full bg-good-soft px-1.5 text-[10px] font-semibold leading-4 text-good">
    Prep
  </span>
);

export const KindMark = ({ kind }: { kind: CalendarEvent["kind"] }) => {
  const cls =
    kind === "recorded"
      ? "h-2.5 w-3.5 rounded-[3px] bg-ink"
      : kind === "scheduled"
        ? "h-2.5 w-3.5 rounded-[3px] border border-ink"
        : kind === "follow_up"
          ? "h-2.5 w-3.5 rounded-full border border-dashed border-brand-red bg-brand-red-soft"
          : kind === "extracted"
            ? "h-2.5 w-3.5 rounded-[3px] border border-dashed border-ink-3"
            : "size-1.5 rounded-full bg-ink-3";
  return <span className={`inline-block shrink-0 ${cls}`} aria-hidden />;
};
