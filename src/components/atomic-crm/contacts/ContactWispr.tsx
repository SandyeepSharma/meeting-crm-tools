// Wispr CRM parts of the person page (PRD 7.9): unified timeline and the right column
// (status, importance, strength, how we know each other, next follow-up, what to give them next,
// background, promises both ways, related people, scorecard trend).
import type { Identifier } from "ra-core";
import {
  useGetList,
  useGetMany,
  useGetOne,
  useNotify,
  useRecordContext,
  useUpdate,
} from "ra-core";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  FileText,
  Gift,
  Mail,
  RefreshCw,
  StickyNote,
  Video,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type {
  Contact,
  ContactNote,
  Draft,
  MeetingListItem,
  PromiseRow,
  Proposal,
  Recap,
  Relationship,
  UpsellOpportunity,
} from "../types";
import { callAi } from "../wispr/ai/aiClient";
import { useContactMeetings } from "../wispr/shared/hooks";
import { clearFollowUp } from "../wispr/shared/followUp";
import { dueLabel, relativeTime, shortDate, todayIso } from "../wispr/shared/dates";
import { formatMoney } from "../wispr/shared/money";
import {
  DueBadge,
  EmptyState,
  EvidenceHover,
  ScorePill,
  SectionLabel,
  StrengthSignal,
  TypingText,
  strengthLabel,
} from "../wispr/shared/ui";

const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const nameOf = (c?: Pick<Contact, "first_name" | "last_name"> | null) =>
  c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() : "";

const useContactUpdate = () => {
  const record = useRecordContext<Contact>();
  const [update] = useUpdate<Contact>();
  const notify = useNotify();
  return (data: Partial<Contact>, message?: string) =>
    record &&
    update(
      "contacts",
      { id: record.id, data, previousData: record },
      {
        mutationMode: "optimistic",
        onSuccess: () => message && notify(message),
        onError: () => notify("Could not save", { type: "error" }),
      },
    );
};

/** Promises with this person, all statuses (for the timeline and the open list). */
export const useContactPromises = (contactId?: Identifier) =>
  useGetList<PromiseRow>(
    "promise_ledger",
    {
      pagination: { page: 1, perPage: 200 },
      sort: { field: "due_date", order: "ASC" },
      filter: { contact_id: contactId },
    },
    { enabled: contactId != null },
  );

/* ---------------------------------------------------------------- timeline */

type TimelineItem = {
  key: string;
  date: string;
  icon: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  right?: ReactNode;
  link?: string;
};

export const ContactTimeline = ({ contact }: { contact: Contact }) => {
  const { data: meetings, isPending } = useContactMeetings(contact.id, 50);
  const { data: notes = [] } = useGetList<ContactNote>("contact_notes", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "date", order: "DESC" },
    filter: { contact_id: contact.id },
  });
  const { data: promises = [] } = useContactPromises(contact.id);
  const meetingIds = meetings.map((m) => m.id);
  const { data: recaps = [] } = useGetList<Recap>(
    "recaps",
    {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "DESC" },
      filter: { "meeting_id@in": `(${meetingIds.join(",")})` },
    },
    { enabled: meetingIds.length > 0 },
  );
  const { data: proposals = [] } = useGetList<Proposal>("proposals", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "DESC" },
    filter: { contact_id: contact.id },
  });
  const { data: drafts = [] } = useGetList<Draft>("drafts", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "DESC" },
    filter: { contact_id: contact.id, status: "sent" },
  });

  const items = useMemo(() => {
    const out: TimelineItem[] = [];
    const nowIso = new Date().toISOString();
    for (const m of meetings) {
      if (!m.started_at) continue;
      const upcoming = m.status === "scheduled" || m.started_at > nowIso;
      out.push({
        key: `m${m.id}`,
        date: m.started_at,
        icon: <Video className="size-3.5" />,
        title: m.title,
        body: upcoming ? "Coming up, prep is on the meeting page" : m.summary_en?.one_liner,
        right: upcoming ? (
          <span className="rounded-full border border-ink px-1.5 text-[10.5px] font-semibold leading-4 text-ink">
            Scheduled
          </span>
        ) : (
          <ScorePill score={m.score} />
        ),
        link: `/meetings/${m.id}/show`,
      });
    }
    for (const n of notes) {
      out.push({
        key: `n${n.id}`,
        date: n.date,
        icon: <StickyNote className="size-3.5" />,
        title: "Note",
        body: <span className="line-clamp-3 whitespace-pre-line">{n.text}</span>,
      });
    }
    for (const p of promises) {
      const mine = p.direction !== "they_owe";
      const opened = p.created_at ?? p.meeting_started_at;
      if (opened) {
        out.push({
          key: `po${p.id}`,
          date: opened,
          icon: mine ? (
            <ArrowUpRight className="size-3.5" />
          ) : (
            <ArrowDownLeft className="size-3.5" />
          ),
          title: mine ? "Promise opened, you owe" : "Promise opened, they owe",
          body: (
            <EvidenceHover
              quote={p.evidence_quote}
              tsSec={p.evidence_ts_sec}
              meetingTitle={p.meeting_title}
            >
              {p.text}
            </EvidenceHover>
          ),
          right: p.status === "open" ? <DueBadge due={p.due_date} status={p.status} /> : null,
        });
      }
      if (p.status === "done" && p.done_date) {
        out.push({
          key: `pc${p.id}`,
          date: p.done_date,
          icon: <CheckCircle2 className="size-3.5 text-good" />,
          title: "Promise kept",
          body: p.text,
        });
      }
    }
    for (const r of recaps) {
      if (r.sent_at)
        out.push({
          key: `rs${r.id}`,
          date: r.sent_at,
          icon: <Mail className="size-3.5" />,
          title: "Recap sent",
          link: `/meetings/${r.meeting_id}/show?tab=recap`,
        });
      if (r.first_viewed_at)
        out.push({
          key: `rv${r.id}`,
          date: r.first_viewed_at,
          icon: <Eye className="size-3.5" />,
          title: `Recap viewed${r.view_count > 1 ? ` ${r.view_count} times` : ""}`,
          link: `/meetings/${r.meeting_id}/show?tab=recap`,
        });
    }
    for (const p of proposals) {
      out.push({
        key: `pr${p.id}`,
        date: p.viewed_at ?? p.sent_at ?? p.created_at,
        icon: <FileText className="size-3.5" />,
        title: p.viewed_at
          ? "Proposal viewed"
          : p.sent_at
            ? "Proposal sent"
            : "Proposal drafted",
        body: p.title,
        link: `/proposals/${p.id}`,
      });
    }
    for (const d of drafts) {
      if (d.sent_at)
        out.push({
          key: `d${d.id}`,
          date: d.sent_at,
          icon: <Mail className="size-3.5" />,
          title: "Email sent",
          body: d.subject,
        });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [meetings, notes, promises, recaps, proposals, drafts]);

  if (isPending) return <div className="h-40 rounded-[12px] bg-hover shimmer" />;
  if (!items.length)
    return (
      <EmptyState
        title="Nothing yet"
        body="Calls, notes, promises, recaps and proposals with this person appear here."
      />
    );

  return (
    <ol className="relative flex flex-col">
      {items.map((it, i) => (
        <li key={it.key} className="rise-in flex gap-3" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
          <div className="flex flex-col items-center">
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface text-ink-3">
              {it.icon}
            </span>
            {i < items.length - 1 && <span className="w-px flex-1 bg-hairline" />}
          </div>
          <div className="min-w-0 flex-1 pb-5">
            <div className="flex items-center gap-2">
              {it.link ? (
                <Link to={it.link} className="truncate text-[13.5px] font-medium text-ink no-underline hover:underline">
                  {it.title}
                </Link>
              ) : (
                <span className="truncate text-[13.5px] font-medium text-ink">{it.title}</span>
              )}
              {it.right}
              <span className="num ml-auto shrink-0 text-[12px] text-ink-3" title={it.date}>
                {shortDate(it.date)}
              </span>
            </div>
            {it.body && <div className="mt-0.5 text-[13px] leading-snug text-ink-2">{it.body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
};

/* ------------------------------------------------------------ right column */

const Section = ({
  title,
  right,
  children,
  id,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
  id?: string;
}) => (
  <section id={id} className="border-b border-hairline py-4 first:pt-0 last:border-b-0">
    <SectionLabel right={right}>{title}</SectionLabel>
    {children}
  </section>
);

const selectCls =
  "h-8 w-full rounded-[8px] border border-border bg-surface px-2 text-[13px] text-ink max-md:h-11 max-md:text-[16px]";

export const ImportanceSelect = () => {
  const record = useRecordContext<Contact>();
  const { wispr } = useConfigurationContext();
  const save = useContactUpdate();
  if (!record) return null;
  return (
    <select
      aria-label="Importance"
      className={selectCls}
      value={record.importance ?? ""}
      onChange={(e) => save({ importance: e.target.value || null })}
    >
      <option value="">Not set</option>
      {wispr.importanceLevels.map((l) => (
        <option key={l.value} value={l.value}>
          {l.label}
        </option>
      ))}
    </select>
  );
};

export const RelationshipSelect = () => {
  const record = useRecordContext<Contact>();
  const { wispr } = useConfigurationContext();
  const save = useContactUpdate();
  if (!record) return null;
  return (
    <select
      aria-label="Relationship"
      className={selectCls}
      value={record.relationship_type ?? ""}
      onChange={(e) => save({ relationship_type: e.target.value || null })}
    >
      <option value="">Not set</option>
      {wispr.relationshipTypes.map((l) => (
        <option key={l.value} value={l.value}>
          {l.label}
        </option>
      ))}
    </select>
  );
};

export const StrengthBlock = ({ contact }: { contact: Contact }) => {
  const s = contact.network_strength ?? 0;
  const { data: meetings } = useContactMeetings(contact.id, 20);
  const now = new Date().toISOString();
  const lastMet = meetings.find((m) => m.started_at && m.started_at <= now && m.status !== "scheduled");
  const past = meetings.filter((m) => m.started_at && m.started_at <= now && m.status !== "scheduled");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-ink">
          {strengthLabel(contact.network_strength)}
        </span>
        <StrengthSignal strength={contact.network_strength} />
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden>
        <div className="draw-in h-full rounded-full bg-ink-3" style={{ width: `${Math.round(s * 100)}%` }} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-[12px] text-ink-3">
        <Stat label="Conversations" value={contact.nb_meetings ?? past.length} />
        <Stat
          label="Last met"
          value={lastMet?.started_at ? relativeTime(lastMet.started_at) : "Never"}
        />
        <Stat
          label="Open promises"
          value={(contact.open_i_owe ?? 0) + (contact.open_they_owe ?? 0)}
        />
      </div>
    </div>
  );
};

const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex flex-col">
    <span className="num text-[15px] font-semibold text-ink">{value}</span>
    <span>{label}</span>
  </div>
);

export const HowWeKnow = ({ contact }: { contact: Contact }) => {
  const save = useContactUpdate();
  const { data: introducer } = useGetOne<Contact>(
    "contacts",
    { id: contact.introduced_by_contact_id! },
    { enabled: contact.introduced_by_contact_id != null },
  );
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(contact.relation_note ?? "");
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      {editing ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="text-[13px]"
            placeholder="How you met, what you share"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                save({ relation_note: note || null }, "Saved");
                setEditing(false);
              }}
            >
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-left text-ink-2 hover:text-ink"
        >
          {contact.relation_note || <span className="text-ink-3">Add how you know each other</span>}
        </button>
      )}
      <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[12.5px]">
        <dt className="text-ink-3">Introduced by</dt>
        <dd className="min-w-0 truncate">
          {introducer ? (
            <Link to={`/contacts/${introducer.id}/show`} className="text-accent-ink">
              {nameOf(introducer)}
            </Link>
          ) : (
            <span className="text-ink-3">Nobody recorded</span>
          )}
        </dd>
        <dt className="text-ink-3">First contact</dt>
        <dd className="num">
          {contact.first_contact_date
            ? shortDate(contact.first_contact_date)
            : shortDate(contact.first_seen)}
        </dd>
        {contact.city && (
          <>
            <dt className="text-ink-3">City</dt>
            <dd>{contact.city}</dd>
          </>
        )}
      </dl>
    </div>
  );
};

export const NextFollowUp = ({ contact }: { contact: Contact }) => {
  const save = useContactUpdate();
  const day = contact.next_follow_up?.slice(0, 10) ?? "";
  const late = !!day && day < todayIso();
  const [note, setNote] = useState(contact.next_follow_up_note ?? "");
  const [syncedNote, setSyncedNote] = useState(contact.next_follow_up_note ?? "");
  if ((contact.next_follow_up_note ?? "") !== syncedNote) {
    setSyncedNote(contact.next_follow_up_note ?? "");
    setNote(contact.next_follow_up_note ?? "");
  }
  const { data: source } = useGetOne<{ id: Identifier; title: string }>(
    "meetings",
    { id: contact.next_follow_up_meeting_id! },
    { enabled: contact.next_follow_up_meeting_id != null },
  );
  const quick = [
    { label: "Tomorrow", days: 1 },
    { label: "In 3 days", days: 3 },
    { label: "Next week", days: 7 },
  ];
  const saveNote = () => {
    const next = note.trim();
    if (next !== (contact.next_follow_up_note ?? "")) save({ next_follow_up_note: next || null }, "Reason saved");
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <input
          id="next-follow-up-input"
          type="date"
          aria-label="Next follow-up"
          value={day}
          onChange={(e) =>
            e.target.value
              ? save({ next_follow_up: e.target.value }, `Follow up ${shortDate(e.target.value)}`)
              : save(clearFollowUp(), "Follow-up cleared")
          }
          className={cn(selectCls, "flex-1", late && "border-brand-red text-brand-red")}
        />
        {day && (
          <span className={cn("num shrink-0 text-[12px]", late ? "font-semibold text-brand-red" : "text-ink-3")}>
            {dueLabel(day)}
          </span>
        )}
      </div>
      {day && (
        <div className="flex flex-col gap-1.5" data-testid="follow-up-reason">
          <input
            aria-label="Follow-up reason"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            placeholder="Why follow up? Add a short reason"
            className={cn(selectCls, "w-full")}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
            {source && (
              <Link to={`/meetings/${source.id}/show`} className="min-w-0 truncate text-accent-ink">
                From the call: {source.title}
              </Link>
            )}
            <button
              type="button"
              onClick={() => save(clearFollowUp(), "Follow-up cleared")}
              className="text-ink-3 underline-offset-2 hover:text-ink hover:underline max-md:min-h-9"
            >
              Clear follow-up
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {quick.map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => save({ next_follow_up: todayIso(q.days) }, `Follow up ${shortDate(todayIso(q.days))}`)}
            className="h-7 rounded-full border border-border px-2.5 text-[12px] text-ink-2 hover:bg-hover max-md:h-9"
          >
            {q.label}
          </button>
        ))}
      </div>
      {contact.last_follow_up && (
        <div className="text-[12px] text-ink-3">Last followed up {shortDate(contact.last_follow_up)}</div>
      )}
    </div>
  );
};

/** Hide a person by hand without deleting anything (T29). People whose calls are all archived are hidden automatically. */
export const ArchivePerson = ({ contact }: { contact: Contact }) => {
  const save = useContactUpdate();
  const byHand = !!contact.archived_at;
  return (
    <div className="flex flex-col gap-1.5 text-[12.5px]">
      {contact.is_archived && !byHand && (
        <div className="text-ink-3">Hidden from People because every call with them is archived.</div>
      )}
      <button
        type="button"
        onClick={() =>
          save(
            { archived_at: byHand ? null : new Date().toISOString() },
            byHand ? "Person unarchived" : "Person archived. Show archived on People brings them back.",
          )
        }
        className="h-8 self-start rounded-[8px] border border-border bg-surface px-3 text-[12.5px] font-medium text-ink hover:bg-hover max-md:h-11"
      >
        {byHand ? "Unarchive person" : "Archive person"}
      </button>
    </div>
  );
};

/** "What to give them next": open promises you owe them, then upsell ideas from calls. */
export const GiveThemNext = ({ contact }: { contact: Contact }) => {
  const { data: promises = [] } = useContactPromises(contact.id);
  const { data: upsells = [] } = useGetList<UpsellOpportunity>("upsell_opportunities", {
    pagination: { page: 1, perPage: 20 },
    sort: { field: "id", order: "ASC" },
    filter: { contact_id: contact.id, "status@in": "(idea,pitched)" },
  });
  const owe = promises
    .filter((p) => p.status === "open" && p.direction !== "they_owe")
    .slice(0, 3);
  if (!owe.length && !upsells.length)
    return <div className="text-[13px] text-ink-3">Nothing owed and no ideas yet.</div>;
  return (
    <ul className="flex flex-col gap-2 text-[13px]">
      {owe.map((p) => (
        <li key={`p${p.id}`} className="flex items-start gap-2">
          <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 text-ink-2">{capitalise(p.text.replace(/^You will /, ""))}</span>
          <DueBadge due={p.due_date} status={p.status} />
        </li>
      ))}
      {upsells.slice(0, 3).map((u) => (
        <li key={`u${u.id}`} className="flex items-start gap-2">
          <Gift className="mt-0.5 size-3.5 shrink-0 text-good" />
          <EvidenceHover quote={u.evidence_quote} tsSec={u.evidence_ts_sec}>
            <span className="text-ink-2">{u.title}</span>
          </EvidenceHover>
          {u.est_value != null && (
            <span className="num ml-auto shrink-0 text-[12px] text-good">
              {formatMoney(u.est_value, u.currency)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
};

export const Background = ({ contact }: { contact: Contact }) => {
  const save = useContactUpdate();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(contact.ai_summary ?? contact.background ?? "");
  const summary = fresh ?? contact.ai_summary ?? contact.background;

  const refresh = async () => {
    setBusy(true);
    try {
      const { summary: s } = await callAi({ action: "summarise_contact", contact_id: contact.id });
      setFresh(s);
      setText(s);
      save({ ai_summary: s, ai_summary_updated_at: new Date().toISOString() });
    } catch (e) {
      notify(`Could not refresh the summary: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {editing ? (
        <>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className="text-[13px]" />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                save({ ai_summary: text }, "Background saved");
                setFresh(text);
                setEditing(false);
              }}
            >
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : summary ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-left text-[13px] leading-relaxed text-ink-2 hover:text-ink"
          title="Click to edit"
        >
          {fresh ? <TypingText text={fresh} /> : summary}
        </button>
      ) : (
        <div className="text-[13px] text-ink-3">No background yet.</div>
      )}
      <div className="flex items-center justify-between text-[12px] text-ink-3">
        <span>
          {contact.ai_summary_updated_at
            ? `AI summary, updated ${relativeTime(contact.ai_summary_updated_at)}`
            : "Edit freely, your text wins over AI"}
        </span>
        <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12px]" onClick={refresh} disabled={busy}>
          <RefreshCw className={cn("size-3", busy && "animate-spin")} />
          Refresh summary
        </Button>
      </div>
    </div>
  );
};

export const OpenPromises = ({ contact }: { contact: Contact }) => {
  const { data: promises = [] } = useContactPromises(contact.id);
  const open = promises.filter((p) => p.status === "open" || p.status === "ready_for_review");
  const iOwe = open.filter((p) => p.direction !== "they_owe");
  const theyOwe = open.filter((p) => p.direction === "they_owe");
  if (!open.length) return <div className="text-[13px] text-ink-3">No open promises.</div>;
  const Group = ({ label, rows }: { label: string; rows: PromiseRow[] }) =>
    rows.length ? (
      <div className="flex flex-col gap-1.5">
        <div className="text-[12px] font-medium text-ink-3">{`${label} (${rows.length})`}</div>
        {rows.slice(0, 5).map((p) => (
          <div key={p.id} className="flex items-start gap-2 text-[13px]">
            <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", p.days_late > 0 ? "bg-brand-red" : "bg-ink-3")} />
            <EvidenceHover quote={p.evidence_quote} tsSec={p.evidence_ts_sec} meetingTitle={p.meeting_title}>
              <span className="text-ink-2">{p.text}</span>
            </EvidenceHover>
            <DueBadge due={p.due_date} status={p.status} className="ml-auto shrink-0" />
          </div>
        ))}
        {rows.length > 5 && (
          <Link to="/action-items" className="text-[12px] text-accent-ink">
            {`${rows.length - 5} more in Promises`}
          </Link>
        )}
      </div>
    ) : null;
  return (
    <div className="flex flex-col gap-3">
      <Group label="You owe" rows={iOwe} />
      <Group label="They owe" rows={theyOwe} />
    </div>
  );
};

const kindLabel: Record<string, string> = {
  met_with: "met with",
  introduced: "introduced",
  works_with: "works with",
  reports_to: "reports to",
  referred: "referred",
  knows: "knows",
  mentioned: "mentioned",
};

export const RelatedPeople = ({ contact }: { contact: Contact }) => {
  const { data: from = [] } = useGetList<Relationship>("relationships", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
    filter: { from_contact_id: contact.id },
  });
  const { data: to = [] } = useGetList<Relationship>("relationships", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
    filter: { to_contact_id: contact.id },
  });
  const links = [
    ...from.map((r) => ({ id: r.to_contact_id, kind: r.kind, outgoing: true })),
    ...to
      .filter((r) => r.from_contact_id != null)
      .map((r) => ({ id: r.from_contact_id as Identifier, kind: r.kind, outgoing: false })),
  ];
  const { data: people = [] } = useGetMany<Contact>(
    "contacts",
    { ids: links.map((l) => l.id) },
    { enabled: links.length > 0 },
  );
  if (!links.length) return <div className="text-[13px] text-ink-3">No one linked yet.</div>;
  return (
    <ul className="flex flex-col gap-1.5 text-[13px]">
      {links.map((l) => {
        const p = people.find((x) => String(x.id) === String(l.id));
        if (!p) return null;
        return (
          <li key={`${l.outgoing}-${l.id}-${l.kind}`} className="flex items-center gap-2">
            <Link to={`/contacts/${p.id}/show`} className="font-medium text-ink no-underline hover:underline">
              {nameOf(p)}
            </Link>
            <span className="text-[12px] text-ink-3">
              {l.outgoing ? `${contact.first_name} ${kindLabel[l.kind]}` : `${kindLabel[l.kind]} ${contact.first_name}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

/** Small self-drawing line of call scores with this person, oldest to newest. */
export const ScoreTrend = ({ contact }: { contact: Contact }) => {
  const { data: meetings } = useContactMeetings(contact.id, 30);
  const scored = meetings
    .filter((m: MeetingListItem) => m.score != null && m.started_at)
    .sort((a, b) => a.started_at!.localeCompare(b.started_at!));
  if (!scored.length) return <div className="text-[13px] text-ink-3">No scored calls yet.</div>;
  const w = 220;
  const h = 44;
  const pts = scored.map((m, i) => {
    const x = scored.length === 1 ? w / 2 : (i / (scored.length - 1)) * (w - 8) + 4;
    const y = h - 4 - ((m.score ?? 0) / 100) * (h - 8);
    return [x, y] as const;
  });
  const last = scored[scored.length - 1].score ?? 0;
  const first = scored[0].score ?? 0;
  return (
    <div className="flex items-center gap-3">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" role="img" aria-label="Call score trend">
        <line x1={0} x2={w} y1={h - 4 - 0.7 * (h - 8)} y2={h - 4 - 0.7 * (h - 8)} stroke="var(--hairline)" strokeDasharray="3 3" />
        {pts.length > 1 && (
          <polyline
            className="draw-in"
            points={pts.map((p) => p.join(",")).join(" ")}
            fill="none"
            stroke="var(--ink-3)"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        )}
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i === pts.length - 1 ? 3 : 2} fill={i === pts.length - 1 ? "var(--ink)" : "var(--ink-3)"}>
            <title>{`${scored[i].title}: ${scored[i].score}`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex flex-col items-end gap-1">
        <ScorePill score={last} />
        {scored.length > 1 && (
          <span className={cn("num text-[11px]", last >= first ? "text-good" : "text-brand-red")}>
            {last >= first ? "+" : ""}
            {last - first} since first
          </span>
        )}
      </div>
    </div>
  );
};

export const ContactWisprColumn = ({ contact }: { contact: Contact }) => (
  <>
    <Section title="Network strength">
      <StrengthBlock contact={contact} />
    </Section>
    <Section title="Next follow-up" id="next-follow-up">
      <NextFollowUp contact={contact} />
    </Section>
    <Section title="What to give them next">
      <GiveThemNext contact={contact} />
    </Section>
    <Section title="How we know each other">
      <HowWeKnow contact={contact} />
    </Section>
    <Section title="Background">
      <Background contact={contact} />
    </Section>
    <Section title="Open promises">
      <OpenPromises contact={contact} />
    </Section>
    <Section title="Related people">
      <RelatedPeople contact={contact} />
    </Section>
    <Section title="Scorecard trend">
      <ScoreTrend contact={contact} />
    </Section>
    <Section title="Archive">
      <ArchivePerson contact={contact} />
    </Section>
  </>
);

export { Section as WisprSection };
