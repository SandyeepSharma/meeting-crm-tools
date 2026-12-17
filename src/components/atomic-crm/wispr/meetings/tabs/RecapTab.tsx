// Recap (PRD 7.5.2): summary by topic, action items both ways, decisions, upsell, people,
// CRM changes to accept, and a side panel with talk share, deal and the previous call.
import { Check, Plus, UserPlus, X } from "lucide-react";
import type { Identifier } from "ra-core";
import {
  useCreate,
  useDataProvider,
  useGetIdentity,
  useGetList,
  useGetOne,
  useNotify,
  useUpdate,
} from "ra-core";
import { useState } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

import type { Deal, Sale, Task } from "../../../types";
import { formatSeconds, shortDate } from "../../shared/dates";
import { formatMoney } from "../../shared/money";
import { EmptyState, EvidenceHover, SectionLabel } from "../../shared/ui";
import type { CrmChangeProposal, Meeting, MeetingParticipant } from "../../types";
import { useRemember } from "../../memory";
import { applyCrmChange, describeChange } from "../crmChanges";
import type { MeetingTab } from "../meetingUtils";
import { Btn, Chip, NativeSelect } from "../parts";
import { usePreviousMeetings, type MeetingData } from "../useMeetingData";

type GoTab = (t: MeetingTab, extra?: Record<string, string>) => void;

/** "12:30" link that jumps to the transcript moment. */
export const TsLink = ({
  sec,
  goTab,
  quote,
}: {
  sec: number | null | undefined;
  goTab: GoTab;
  quote?: string | null;
}) =>
  sec == null ? null : (
    <button
      type="button"
      onClick={() => goTab("transcript", { t: String(sec), ...(quote ? { q: quote } : {}) })}
      className="num shrink-0 cursor-pointer text-[11.5px] text-ink-3 hover:text-accent-ink hover:underline"
      title="Jump to this moment in the transcript"
    >
      {formatSeconds(sec)}
    </button>
  );

export const RecapTab = ({
  meeting,
  data,
  goTab,
}: {
  meeting: Meeting;
  data: MeetingData;
  goTab: GoTab;
}) => {
  const topics = meeting.summary_en?.topics ?? [];
  const contactIds = data.participants
    .filter((p) => p.role !== "self" && p.contact_id != null)
    .map((p) => p.contact_id as Identifier);
  const previous = usePreviousMeetings(meeting, contactIds);
  const peopleMentioned = data.participants.filter(
    (p) => p.role === "mentioned" || (p.role !== "self" && p.contact_id == null),
  );

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-8">
        <section className="flex flex-col gap-3">
          <h2 className="section-title text-ink">Summary</h2>
          {meeting.summary_en?.one_liner && (
            <p className="text-[14.5px] leading-relaxed text-ink">{meeting.summary_en.one_liner}</p>
          )}
          {topics.length > 0 ? (
            <ol className="flex flex-col gap-4">
              {topics.map((t, i) => (
                <li key={i} className="flex flex-col gap-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[13.5px] font-semibold text-ink">{t.title}</span>
                    <TsLink sec={t.ts_sec} goTab={goTab} />
                  </div>
                  <ul className="flex list-disc flex-col gap-0.5 pl-4 text-[13px] leading-relaxed text-ink-2">
                    {t.bullets.map((b, j) => (
                      <li key={j}>{b}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          ) : meeting.wispr_summary_md ? (
            <details className="rounded-[12px] border border-hairline bg-surface p-3 text-[13px] text-ink-2">
              <summary className="cursor-pointer text-[12.5px] font-medium text-ink">
                Wispr's own summary
              </summary>
              <div className="mt-2 whitespace-pre-wrap leading-relaxed">{meeting.wispr_summary_md}</div>
            </details>
          ) : !meeting.summary_en?.one_liner ? (
            <p className="text-[13px] text-ink-3">No summary yet. It appears once the call is processed.</p>
          ) : (
            <p className="text-[12px] text-ink-3">Topic breakdown appears once the transcript is processed.</p>
          )}
        </section>

        <ActionItems meeting={meeting} data={data} goTab={goTab} />

        <section className="flex flex-col gap-3">
          <h2 className="section-title text-ink">Decisions</h2>
          {data.decisions.length ? (
            <ul className="flex flex-col gap-2">
              {data.decisions.map((d) => (
                <li key={d.id} className="flex items-start gap-2 text-[13.5px] text-ink">
                  <span className="mt-2 h-px w-3 shrink-0 bg-ink" />
                  <EvidenceHover quote={d.evidence_quote} tsSec={d.evidence_ts_sec} meetingTitle={meeting.title}>
                    <span className="leading-relaxed">{d.text}</span>
                  </EvidenceHover>
                  <TsLink sec={d.evidence_ts_sec} goTab={goTab} quote={d.evidence_quote} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-3">No decisions recorded.</p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="section-title text-ink">Upsell opportunities</h2>
          {data.upsell.length ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {data.upsell.map((u) => (
                <li key={u.id} className="flex flex-col gap-1 rounded-[12px] border border-hairline bg-surface p-3">
                  <div className="flex items-start justify-between gap-2">
                    <EvidenceHover quote={u.evidence_quote} tsSec={u.evidence_ts_sec} meetingTitle={meeting.title}>
                      <span className="text-[13px] font-semibold text-good">{u.title}</span>
                    </EvidenceHover>
                    {u.est_value != null && (
                      <span className="num text-[12px] font-semibold text-ink">
                        {formatMoney(u.est_value, u.currency)}
                      </span>
                    )}
                  </div>
                  {u.rationale && <p className="text-[12.5px] leading-snug text-ink-2">{u.rationale}</p>}
                  <div className="flex items-center gap-2">
                    <Chip tone={u.status === "won" ? "good" : "grey"}>{u.status}</Chip>
                    <TsLink sec={u.evidence_ts_sec} goTab={goTab} quote={u.evidence_quote} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-3">No upsell spotted on this call.</p>
          )}
        </section>

        <PeopleMentioned people={peopleMentioned} meeting={meeting} />

        <CrmChanges proposals={data.proposals} />
      </div>

      <aside className="flex flex-col gap-4">
        <TalkShare participants={data.participants} />
        <LinkedDeal dealId={meeting.deal_id} />
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <SectionLabel>Previous call</SectionLabel>
          {previous[0] ? (
            <Link
              to={`/meetings/${previous[0].id}/show?tab=recap`}
              className="flex flex-col gap-0.5 text-ink no-underline hover:underline"
            >
              <span className="text-[13px] font-medium">{previous[0].title}</span>
              <span className="text-[12px] text-ink-3">{shortDate(previous[0].started_at)}</span>
            </Link>
          ) : (
            <p className="text-[12.5px] text-ink-3">This was the first call.</p>
          )}
        </div>
      </aside>
    </div>
  );
};

const GROUPS: { key: "i_owe" | "they_owe" | "team"; label: string }[] = [
  { key: "i_owe", label: "I owe" },
  { key: "they_owe", label: "They owe" },
  { key: "team", label: "Team" },
];

const ActionItems = ({
  meeting,
  data,
  goTab,
}: {
  meeting: Meeting;
  data: MeetingData;
  goTab: GoTab;
}) => {
  const [create] = useCreate();
  const notify = useNotify();
  const [draft, setDraft] = useState("");
  const [added, setAdded] = useState<Task[]>([]);
  const { data: sales } = useGetList<Sale>("sales", { pagination: { page: 1, perPage: 100 } });
  const { data: identity } = useGetIdentity();
  const tasks = [...data.tasks, ...added.filter((a) => !data.tasks.some((t) => t.id === a.id))];
  const firstContact = data.participants.find((p) => p.role !== "self" && p.contact_id)?.contact_id;

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    create(
      "tasks",
      {
        data: {
          text,
          type: "none",
          direction: "i_owe",
          status: "open",
          priority: 2,
          meeting_id: meeting.id,
          contact_id: firstContact ?? null,
          company_id: meeting.company_id,
          deal_id: meeting.deal_id,
          owner_sales_id: identity?.id ?? null,
          sales_id: identity?.id,
          created_by: "user",
          due_date: null,
        },
      },
      {
        onSuccess: (t) => {
          setAdded((a) => [...a, t as Task]);
          setDraft("");
        },
        onError: (e) => notify((e as Error).message, { type: "error" }),
      },
    );
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="section-title text-ink">Action items</h2>
      <div className="flex items-center gap-2 rounded-[10px] border border-hairline bg-surface px-3">
        <Plus className="size-3.5 text-ink-3" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Type a new action item and press Enter"
          className="h-9 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3 max-md:h-11 max-md:text-[16px]"
        />
      </div>
      {tasks.length === 0 && (
        <p className="text-[13px] text-ink-3">No promises were made on this call.</p>
      )}
      {GROUPS.map((g) => {
        const items = tasks.filter((t) =>
          g.key === "i_owe"
            ? t.direction === "i_owe" || t.direction === "internal" || !t.direction
            : t.direction === g.key,
        );
        if (!items.length) return null;
        return (
          <div key={g.key} className="flex flex-col">
            <div className="mb-1 flex items-center gap-2">
              <span className="eyebrow">{g.label}</span>
              <span className="num text-[11px] text-ink-3">{items.length}</span>
            </div>
            <ul className="rounded-[12px] border border-hairline bg-surface">
              {items.map((t) => (
                <ActionRow
                  key={t.id}
                  task={t}
                  goTab={goTab}
                  sales={sales ?? []}
                  participants={data.participants}
                  meetingTitle={meeting.title}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
};

const ActionRow = ({
  task,
  goTab,
  sales,
  participants,
  meetingTitle,
}: {
  task: Task;
  goTab: GoTab;
  sales: Sale[];
  participants: MeetingParticipant[];
  meetingTitle: string;
}) => {
  const [update] = useUpdate();
  const remember = useRemember();
  const [t, setT] = useState(task);
  const [editing, setEditing] = useState(false);
  const save = (patch: Partial<Task>) => {
    const next = { ...t, ...patch };
    setT(next);
    update("tasks", { id: t.id, data: { ...patch, edited: true }, previousData: t });
    // learn it (T12): how the user words and dates promises
    const was = t.text.slice(0, 120);
    if (patch.text && patch.text !== t.text)
      remember("note", `promise_text:${t.id}`, { text: `The user reworded a promise from "${was}" to "${patch.text.slice(0, 120)}".` }, t.meeting_id);
    if ("due_date" in patch && patch.due_date !== t.due_date)
      remember("note", `promise_due:${t.id}`, { text: `The user changed the due date of "${was}" to ${patch.due_date ? String(patch.due_date).slice(0, 10) : "none"}.` }, t.meeting_id);
  };
  const done = t.status === "done";
  const late =
    !done && t.due_date && new Date(t.due_date).getTime() < new Date().setHours(0, 0, 0, 0);
  const owesContact = t.direction === "they_owe";
  return (
    <li className="group/row flex flex-wrap items-start gap-x-3 gap-y-1.5 border-b border-hairline px-3 py-2.5 last:border-0">
      <button
        type="button"
        aria-label={done ? "Mark open" : "Mark done"}
        aria-pressed={done}
        onClick={() => save({ status: done ? "open" : "done" })}
        className={cn(
          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border max-md:size-6",
          done ? "border-ink bg-ink text-page" : "border-border bg-surface",
        )}
      >
        {done && <Check className="size-3" />}
      </button>
      <div className="flex min-w-0 flex-1 basis-[240px] items-start gap-2">
        {editing ? (
          <input
            autoFocus
            defaultValue={t.text}
            onBlur={(e) => {
              setEditing(false);
              if (e.target.value.trim() && e.target.value !== t.text) save({ text: e.target.value.trim() });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setEditing(false);
            }}
            className="h-7 flex-1 rounded-[6px] border border-border bg-surface px-2 text-[13px] text-ink outline-none max-md:text-[16px]"
          />
        ) : (
          <EvidenceHover quote={t.evidence_quote} tsSec={t.evidence_ts_sec} meetingTitle={meetingTitle}>
            <span
              onDoubleClick={() => setEditing(true)}
              className={cn(
                "text-[13px] leading-snug text-ink",
                done && "text-ink-3 line-through",
              )}
              title="Double click to edit"
            >
              {t.text}
              {t.edited && <span className="ml-1.5 text-[10.5px] text-ink-3">edited</span>}
            </span>
          </EvidenceHover>
        )}
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="shrink-0 text-[11px] text-ink-3 opacity-0 hover:text-ink focus:opacity-100 group-hover/row:opacity-100 max-md:opacity-100"
          >
            Edit
          </button>
        )}
        <TsLink sec={t.evidence_ts_sec} goTab={goTab} quote={t.evidence_quote} />
      </div>
      <div className="flex items-center gap-1.5">
        <NativeSelect
          aria-label="Priority"
          value={String(t.priority ?? 2)}
          onChange={(e) => save({ priority: Number(e.target.value) as 1 | 2 | 3 })}
          className={cn(
            "h-7 w-14 px-1 text-[11.5px] font-semibold",
            (t.priority ?? 2) === 1 ? "text-brand-red" : (t.priority ?? 2) === 2 ? "text-warn" : "text-ink-3",
          )}
        >
          <option value="1">P1</option>
          <option value="2">P2</option>
          <option value="3">P3</option>
        </NativeSelect>
        <input
          type="date"
          aria-label="Due date"
          value={t.due_date ? t.due_date.slice(0, 10) : ""}
          onChange={(e) => save({ due_date: e.target.value || null })}
          className={cn(
            "num h-7 w-[120px] rounded-[8px] border border-border bg-surface px-1.5 text-[11.5px] max-md:h-11 max-md:text-[16px]",
            late ? "font-semibold text-brand-red" : "text-ink-2",
          )}
        />
        {owesContact ? (
          <NativeSelect
            aria-label="Who owes it"
            value={(t.owner_contact_id ?? t.contact_id) != null ? String(t.owner_contact_id ?? t.contact_id) : ""}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              save({ contact_id: id, owner_contact_id: id });
            }}
            className="h-7 w-[130px] text-[11.5px]"
          >
            <option value="">Unassigned</option>
            {participants
              .filter((p) => p.contact_id != null && p.role !== "self")
              .map((p) => (
                <option key={p.id} value={String(p.contact_id)}>
                  {p.display_name}
                </option>
              ))}
          </NativeSelect>
        ) : (
          <NativeSelect
            aria-label="Owner"
            value={t.owner_sales_id != null ? String(t.owner_sales_id) : ""}
            onChange={(e) => save({ owner_sales_id: e.target.value ? Number(e.target.value) : null })}
            className="h-7 w-[130px] text-[11.5px]"
          >
            <option value="">Unassigned</option>
            {sales.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.first_name} {s.last_name}
              </option>
            ))}
          </NativeSelect>
        )}
      </div>
    </li>
  );
};

const PeopleMentioned = ({
  people,
  meeting,
}: {
  people: MeetingParticipant[];
  meeting: Meeting;
}) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const { data: identity } = useGetIdentity();
  const [addedIds, setAddedIds] = useState<Identifier[]>([]);
  if (!people.length) return null;
  const add = async (p: MeetingParticipant) => {
    const [first, ...rest] = p.display_name.split(" ");
    const now = new Date().toISOString();
    try {
      const { data: c } = await dataProvider.create("contacts", {
        data: {
          first_name: first,
          last_name: rest.join(" "),
          company_id: meeting.company_id,
          email_jsonb: p.email ? [{ email: p.email, type: "Work" }] : [],
          phone_jsonb: [],
          first_seen: now,
          last_seen: now,
          tags: [],
          has_newsletter: false,
          status: "cold",
          sales_id: identity?.id,
        },
      });
      await dataProvider.update("meeting_participants", {
        id: p.id,
        data: { contact_id: c.id },
        previousData: p,
      });
      setAddedIds((a) => [...a, p.id]);
      notify(`${p.display_name} added to People`, { type: "info" });
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="section-title text-ink">People mentioned</h2>
      <ul className="flex flex-wrap gap-2">
        {people.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-full border border-hairline bg-surface py-1 pl-3 pr-1 text-[12.5px]">
            <span className="text-ink">{p.display_name}</span>
            {p.contact_id == null && !addedIds.includes(p.id) ? (
              <Btn size="sm" variant="quiet" onClick={() => add(p)}>
                <UserPlus /> Add
              </Btn>
            ) : (
              <span className="pr-2 text-[11px] text-good">In People</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

const CrmChanges = ({ proposals }: { proposals: CrmChangeProposal[] }) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const { data: identity } = useGetIdentity();
  const [local, setLocal] = useState<Record<string, CrmChangeProposal["status"]>>({});
  const [busy, setBusy] = useState<Identifier | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const remember = useRemember();
  const decide = async (p: CrmChangeProposal, accept: boolean) => {
    const why = (notes[String(p.id)] ?? "").trim();
    setBusy(p.id);
    try {
      if (accept) await applyCrmChange(dataProvider, p, identity?.id);
      const status = accept ? "accepted" : "rejected";
      await dataProvider.update("crm_change_proposals", {
        id: p.id,
        data: { status, decided_at: new Date().toISOString(), decided_by: identity?.id ?? null, decision_note: why || null },
        previousData: p,
      });
      setLocal((l) => ({ ...l, [String(p.id)]: status }));
      // learn it (T12): which proposals the user wants and which they do not
      remember(
        "note",
        `crm_change:${p.kind}:${describeChange(p)}`.slice(0, 200),
        { text: `The user ${status} the CRM change "${describeChange(p)}". ${accept ? "Propose similar changes." : "Do not propose this again."}${why ? ` Reason: ${why}` : ""}` },
        p.meeting_id,
      );
      if (accept) notify(`Done: ${describeChange(p)}`, { type: "info" });
    } catch (e) {
      notify(`Could not apply: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="section-title text-ink">CRM changes proposed</h2>
      {proposals.length === 0 ? (
        <EmptyState title="Nothing to review" body="When a call mentions a new person, company or deal move, it shows up here to accept or reject." />
      ) : (
        <ul className="rounded-[12px] border border-hairline bg-surface">
          {proposals.map((p) => {
            const status = local[String(p.id)] ?? p.status;
            const pending = status === "pending";
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-2.5 last:border-0">
                <span className={cn("text-[13px]", pending ? "text-ink" : "text-ink-3")}>
                  {describeChange(p)}
                </span>
                {pending ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <input
                      value={notes[String(p.id)] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [String(p.id)]: e.target.value }))}
                      placeholder="Why? (optional)"
                      aria-label={`Note for: ${describeChange(p)}`}
                      className="h-7 w-40 rounded-[8px] border border-border bg-surface px-2 text-[12px] text-ink outline-none placeholder:text-ink-3 max-md:h-11 max-md:w-full max-md:text-[16px]"
                    />
                    <Btn size="sm" variant="primary" disabled={busy === p.id} onClick={() => decide(p, true)}>
                      <Check /> Accept
                    </Btn>
                    <Btn size="sm" disabled={busy === p.id} onClick={() => decide(p, false)}>
                      <X /> Reject
                    </Btn>
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    {(p.decision_note || notes[String(p.id)]) && (
                      <span className="max-w-[16rem] truncate text-[11.5px] text-ink-3" title={p.decision_note ?? notes[String(p.id)]}>
                        {p.decision_note ?? notes[String(p.id)]}
                      </span>
                    )}
                    <Chip tone={status === "rejected" ? "grey" : "good"}>
                      {status === "auto_accepted" ? "Auto accepted" : status === "accepted" ? "Accepted" : "Rejected"}
                    </Chip>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export const TalkShare = ({ participants }: { participants: MeetingParticipant[] }) => {
  const speakers = participants.filter((p) => p.talk_pct != null);
  return (
    <div className="rounded-[14px] border border-hairline bg-surface p-4">
      <SectionLabel>Talk share</SectionLabel>
      {speakers.length === 0 ? (
        <p className="text-[12.5px] text-ink-3">No talk data yet.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {speakers.map((p) => (
            <li key={p.id} className="flex flex-col gap-1">
              <div className="flex justify-between text-[12.5px]">
                <span className="text-ink">{p.role === "self" ? "You" : p.display_name}</span>
                <span className="num text-ink-3">{Math.round(p.talk_pct!)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-hairline">
                <div
                  className={cn("h-full rounded-full", p.role === "self" ? "bg-accent-ink" : "bg-ink")}
                  style={{ width: `${p.talk_pct}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const LinkedDeal = ({ dealId }: { dealId: Identifier | null }) => {
  const { data: deal } = useGetOne<Deal>("deals", { id: dealId! }, { enabled: dealId != null });
  return (
    <div className="rounded-[14px] border border-hairline bg-surface p-4">
      <SectionLabel>Linked deal</SectionLabel>
      {deal ? (
        <Link to={`/deals/${deal.id}/show`} className="flex flex-col gap-1 text-ink no-underline">
          <span className="text-[13px] font-medium hover:underline">{deal.name}</span>
          <span className="flex items-center gap-2 text-[12px] text-ink-3">
            <Chip>{String(deal.stage).replace(/-/g, " ")}</Chip>
            {deal.amount ? <span className="num">{formatMoney(deal.amount, deal.currency)}</span> : null}
          </span>
        </Link>
      ) : (
        <p className="text-[12.5px] text-ink-3">No deal linked.</p>
      )}
    </div>
  );
};
