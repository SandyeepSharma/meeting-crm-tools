// Home (PRD 7.1): open the app and know what matters right now. Mesh-style calm feed with
// eyebrow-labelled groups; people open in the right pane.
import type { Identifier } from "ra-core";
import { useGetIdentity, useNotify } from "ra-core";
import {
  AlarmClock,
  ArrowDown,
  ArrowUp,
  BellRing,
  CalendarDays,
  ChevronDown,
  Clock,
  RefreshCw,
  Sparkles,
  Sun,
  Video,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { PromiseRow } from "../../types";
import { callAi } from "../ai/aiClient";
import type { Draft, MeetingListItem } from "../types";
import { useRightPane } from "../layout/RightPaneContext";
import { greeting, shortDate, timeOfDay } from "../shared/dates";
import {
  Avatarish,
  EmptyState,
  EvidenceHover,
  Kbd,
  ScorePill,
  SourceLink,
} from "../shared/ui";
import { DraftDialog } from "../actionItems/DraftDialog";
import { DoneCircle, PersonChip, RowButton } from "../actionItems/PromiseBits";
import { SnoozeDialog } from "../actionItems/SnoozeDialog";
import { usePromiseActions } from "../actionItems/promiseActions";
import { useRowKeys } from "../actionItems/useRowKeys";
import { BriefLineItem } from "../brief/DailyBriefPage";
import { useDailyBrief } from "../brief/useDailyBrief";
import { buildNudges } from "./buildNudges";
import { NowCard } from "./NowCard";
import { startsIn } from "./startsIn";
import { useHomeData } from "./useHomeData";

const LATE_LIMIT = 5;
const WAITING_LIMIT = 4;

/* ---------- layout pieces ---------- */

const Group = ({
  label,
  count,
  tone,
  right,
  children,
}: {
  label: string;
  count?: number;
  tone?: "late";
  right?: ReactNode;
  children: ReactNode;
}) => (
  <section className="rise-in mt-8">
    <div className="mb-1.5 flex items-center justify-between px-1">
      <div className="eyebrow flex items-center gap-2">
        {label}
        {count != null && count > 0 && (
          <span
            className={cn(
              "num rounded-full px-1.5 text-[10.5px] tracking-normal",
              tone === "late" ? "bg-brand-red-soft text-brand-red" : "bg-hover text-ink-3",
            )}
          >
            {count}
          </span>
        )}
      </div>
      {right}
    </div>
    <div className="divide-y divide-hairline">{children}</div>
  </section>
);

const Row = ({
  rowKey,
  active,
  onSelect,
  lead,
  children,
  trail,
  actions,
}: {
  rowKey: string;
  active: boolean;
  onSelect: () => void;
  lead: ReactNode;
  children: ReactNode;
  trail?: ReactNode;
  actions?: ReactNode;
}) => (
  <div
    data-row-key={rowKey}
    data-active={active || undefined}
    onClick={onSelect}
    className={cn(
      "group relative flex cursor-default flex-col gap-2 rounded-lg px-2 py-3 transition-colors hover:bg-hover md:flex-row md:items-center md:gap-3",
      active && "bg-hover ring-1 ring-accent-ink/30",
    )}
  >
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <div className="flex w-9 shrink-0 justify-center pt-0.5">{lead}</div>
      <div className="min-w-0 flex-1">{children}</div>
      {trail && <div className="shrink-0 pt-0.5 text-[12px] text-ink-3">{trail}</div>}
    </div>
    {actions && (
      <div
        className={cn(
          "flex flex-wrap items-center gap-1.5 pl-12",
          // Desktop: float over the row's right edge on hover so text keeps the full width.
          "md:pointer-events-none md:absolute md:right-2 md:top-1/2 md:-translate-y-1/2 md:rounded-lg md:bg-hover md:pl-3 md:opacity-0 md:shadow-[-12px_0_12px_var(--hover)] md:transition-opacity",
          "md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-within:pointer-events-auto md:focus-within:opacity-100",
          active && "md:pointer-events-auto md:opacity-100",
        )}
      >
        {actions}
      </div>
    )}
  </div>
);

const MutedRow = ({ children }: { children: ReactNode }) => (
  <div className="px-2 py-3 pl-14 text-[13px] text-ink-3">{children}</div>
);

const ShowMore = ({
  open,
  hidden,
  onClick,
}: {
  open: boolean;
  hidden: number;
  onClick: () => void;
}) =>
  hidden > 0 || open ? (
    <button
      type="button"
      onClick={onClick}
      className="ml-12 inline-flex h-11 items-center gap-1 text-[12.5px] text-ink-3 hover:text-ink md:h-9"
    >
      <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      {open ? "Show less" : `Show ${hidden} more`}
    </button>
  ) : null;

const StatChip = ({
  to,
  onClick,
  tone,
  icon: Icon,
  children,
}: {
  to?: string;
  onClick?: () => void;
  tone?: "late";
  icon: typeof Clock;
  children: ReactNode;
}) => {
  const cls = cn(
    "inline-flex h-11 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium no-underline transition-colors md:h-8",
    tone === "late"
      ? "border-transparent bg-brand-red-soft text-brand-red hover:opacity-90"
      : "border-border bg-surface text-ink-2 hover:bg-hover hover:text-ink",
  );
  const body = (
    <>
      <Icon className="size-3.5" />
      <span className="num">{children}</span>
    </>
  );
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
};

/* ---------- promise text with evidence ---------- */

const PromiseText = ({ p }: { p: PromiseRow }) => (
  <EvidenceHover
    quote={p.evidence_quote}
    tsSec={p.evidence_ts_sec}
    meetingId={p.meeting_id}
    meetingTitle={p.meeting_title}
  >
    <span className="text-[14px] leading-snug text-ink">{p.text}</span>
  </EvidenceHover>
);

const PromiseMeta = ({ p }: { p: PromiseRow }) => (
  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
    <PersonChip contactId={p.contact_id} name={p.contact_name} />
    <SourceLink meetingId={p.meeting_id} meetingTitle={p.meeting_title} tsSec={p.evidence_ts_sec} />
  </div>
);

/* ---------- page ---------- */

export const HomePage = () => {
  const { identity } = useGetIdentity();
  const navigate = useNavigate();
  const notify = useNotify();
  const { openContact } = useRightPane();
  const data = useHomeData();
  const actions = usePromiseActions();
  const brief = useDailyBrief();

  const [showUpcoming, setShowUpcoming] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const [nudgeState, setNudgeState] = useState<{
    task: PromiseRow;
    draft: Draft | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [snoozing, setSnoozing] = useState<PromiseRow | null>(null);

  const firstName = (identity?.fullName ?? "").split(" ")[0] || "there";
  const lateRows = data.late.data ?? [];
  const lateTotal = data.late.total ?? lateRows.length;
  const waitingRows = data.theyOwe.data ?? [];
  const waitingTotal = data.theyOwe.total ?? waitingRows.length;
  const meetings = data.meetings.data ?? [];
  const contacts = data.contacts.data ?? [];

  const lateShown = lateOpen ? lateRows : lateRows.slice(0, LATE_LIMIT);
  const waitingShown = waitingOpen ? waitingRows : waitingRows.slice(0, WAITING_LIMIT);
  const lateIds = new Set(lateRows.map((p) => String(p.id)));
  const todayPromises = (data.dueToday.data ?? []).filter((p) => !lateIds.has(String(p.id)));
  const followUps = contacts.filter(
    (c) => c.next_follow_up && c.next_follow_up.slice(0, 10) === data.today,
  );

  const nudges = buildNudges({
        now: new Date(),
        contacts,
        meetings,
        latePromises: lateRows,
        deals: data.deals.data ?? [],
      });

  // Every promise row in visual order, for j/k.
  const promiseByKey = new Map<string, PromiseRow>();
  lateShown.forEach((p) => promiseByKey.set(`p-${p.id}`, p));
  todayPromises.forEach((p) => promiseByKey.set(`p-${p.id}`, p));
  waitingShown.forEach((p) => promiseByKey.set(`p-${p.id}`, p));
  const keys = [...promiseByKey.keys()];

  const { active, setActive } = useRowKeys(keys, {
    onDone: (k) => {
      const p = promiseByKey.get(k);
      if (p) actions.markDone(p);
    },
    onSnooze: (k) => {
      const p = promiseByKey.get(k);
      if (p) setSnoozing(p);
    },
    onOpen: (k) => {
      const p = promiseByKey.get(k);
      if (!p) return;
      if (p.contact_id != null) openContact(p.contact_id);
      else if (p.meeting_id != null) navigate(`/meetings/${p.meeting_id}/show`);
    },
  });

  const select = (key: string, contactId?: Identifier | null) => {
    setActive(key);
    if (contactId != null) openContact(contactId);
  };

  const openNudge = async (task: PromiseRow) => {
    setNudgeState({ task, draft: null, loading: true, error: null });
    try {
      const draft = await actions.nudge(task);
      setNudgeState({ task, draft, loading: false, error: null });
      actions.markNudged(task);
    } catch (e) {
      setNudgeState({ task, draft: null, loading: false, error: (e as Error).message });
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      await callAi({ action: "sync_now" });
      notify("Sync started", { type: "info" });
    } catch (e) {
      notify(`Could not sync: ${(e as Error).message}`, { type: "error" });
    } finally {
      setSyncing(false);
    }
  };

  const loading = data.meetings.isPending || data.late.isPending;
  const dateLine = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  /* ----- header ----- */
  const header = (
    <header className="mb-7">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="page-title text-ink">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-[13px] text-ink-3">{dateLine}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <StatChip to="/action-items?tab=i_owe&due=late" tone={lateTotal > 0 ? "late" : undefined} icon={AlarmClock}>
          {lateTotal} promise{lateTotal === 1 ? "" : "s"} late
        </StatChip>
        <StatChip to="/action-items?tab=they_owe" icon={Clock}>
          {waitingTotal} waiting on them
        </StatChip>
        {data.next && (
          <StatChip to={`/meetings/${data.next.id}/show?tab=prep`} icon={Video}>
            Next call {startsIn(data.next.started_at)}
          </StatChip>
        )}
      </div>
    </header>
  );

  if (!loading && meetings.length === 0) {
    return (
      <div className="mx-auto max-w-[760px]">
        {header}
        <EmptyState
          icon={<Sparkles className="size-6" />}
          title="Connect Wispr Flow to fill your CRM"
          body={
            <>
              Your calls become promises, people and deals on their own. Sync now, or load the
              demo data to look around first (run <code className="text-ink-2">make start-demo</code>).
            </>
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={syncNow}
                disabled={syncing}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-page hover:opacity-90 disabled:opacity-50 md:h-9"
              >
                <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
                Sync Wispr now
              </button>
              <Link
                to="/meetings/import"
                className="inline-flex h-11 items-center rounded-lg border border-border px-3.5 text-[13px] font-medium text-ink-2 no-underline hover:bg-hover md:h-9"
              >
                Import a call
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const yesterdayLabel = (() => {
    if (!data.lastDay) return "Yesterday";
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yIso = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
    return data.lastDay === yIso ? "Yesterday" : `Last calls, ${shortDate(`${data.lastDay}T12:00:00`)}`;
  })();

  const upcomingRest = data.upcoming.slice(1, 6);

  return (
    <div className="mx-auto max-w-[760px]">
      {header}

      {loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36 w-full rounded-[14px]" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <div className="flex flex-col">
          {/* NOW */}
          <section className="rise-in">
            <div className="mb-2 flex items-center justify-between px-1">
              <div className="eyebrow">Now</div>
              <button
                type="button"
                onClick={() => setShowUpcoming((v) => !v)}
                aria-pressed={showUpcoming}
                className="eyebrow inline-flex h-11 items-center gap-1 !text-accent-ink hover:underline md:h-6"
              >
                Upcoming
                {showUpcoming ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
              </button>
            </div>
            {data.next ? (
              <NowCard meeting={data.next} dossier={data.nextDossier} pastMeetings={meetings} />
            ) : (
              <div className="rounded-[14px] border border-dashed border-border px-4 py-5 text-[13px] text-ink-3">
                No upcoming calls on your calendar.
              </div>
            )}
            {showUpcoming && (
              <div className="mt-2 divide-y divide-hairline">
                {upcomingRest.length === 0 ? (
                  <MutedRow>Nothing else scheduled.</MutedRow>
                ) : (
                  upcomingRest.map((m) => (
                    <Link
                      key={m.id}
                      to={`/meetings/${m.id}/show?tab=prep`}
                      className="flex items-center gap-3 rounded-lg px-2 py-2.5 no-underline hover:bg-hover"
                    >
                      <CalendarDays className="ml-2.5 size-4 shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{m.title}</span>
                      <span className="num shrink-0 text-[12px] text-ink-3">
                        {shortDate(m.started_at)} {timeOfDay(m.started_at)}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            )}
          </section>

          {/* LATE */}
          <Group label="Late" count={lateTotal} tone="late">
            {lateRows.length === 0 ? (
              <MutedRow>Nothing late. Every promise is on time.</MutedRow>
            ) : (
              lateShown.map((p) => (
                <Row
                  key={p.id}
                  rowKey={`p-${p.id}`}
                  active={active === `p-${p.id}`}
                  onSelect={() => select(`p-${p.id}`, p.contact_id)}
                  lead={
                    <span className="num text-[13px] font-semibold text-brand-red" title={`${p.days_late} days late`}>
                      {p.days_late}d
                    </span>
                  }
                  actions={
                    <>
                      <RowButton onClick={() => actions.markDone(p)} busy={actions.busy[String(p.id)] === "done"} title="Mark done (e)">
                        Done
                      </RowButton>
                      <RowButton onClick={() => setSnoozing(p)} busy={actions.busy[String(p.id)] === "snooze"} title="Snooze (s)">
                        Snooze
                      </RowButton>
                      <RowButton icon={Sparkles} onClick={() => actions.startWithAi(p)} busy={actions.busy[String(p.id)] === "ai"}>
                        Start with AI
                      </RowButton>
                    </>
                  }
                >
                  <PromiseText p={p} />
                  <PromiseMeta p={p} />
                </Row>
              ))
            )}
            <ShowMore open={lateOpen} hidden={lateRows.length - lateShown.length} onClick={() => setLateOpen((v) => !v)} />
          </Group>

          {/* TODAY */}
          <Group label="Today" count={todayPromises.length + followUps.length + (data.events.data?.length ?? 0) + data.processedToday.length}>
            {todayPromises.map((p) => (
              <Row
                key={p.id}
                rowKey={`p-${p.id}`}
                active={active === `p-${p.id}`}
                onSelect={() => select(`p-${p.id}`, p.contact_id)}
                lead={<DoneCircle onClick={() => actions.markDone(p)} busy={actions.busy[String(p.id)] === "done"} label="Mark done" />}
                trail={<span className="text-ink-2">Due today</span>}
              >
                <PromiseText p={p} />
                <PromiseMeta p={p} />
              </Row>
            ))}
            {followUps.map((c) => {
              const name = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();
              return (
                <Row key={`f-${c.id}`} rowKey={`f-${c.id}`} active={false} onSelect={() => openContact(c.id)} lead={<Avatarish name={name} size={24} />} trail="Follow-up">
                  <span className="text-[14px] text-ink">
                    Follow up with <PersonChip contactId={c.id} name={name} avatar={false} className="text-[14px] font-medium text-ink" />
                  </span>
                  {c.next_follow_up_note && <div className="mt-0.5 text-[12.5px] text-ink-3">{c.next_follow_up_note}</div>}
                </Row>
              );
            })}
            {(data.events.data ?? []).map((ev) => (
              <Row key={`e-${ev.id}`} rowKey={`e-${ev.id}`} active={false} onSelect={() => ev.contact_id != null && openContact(ev.contact_id)} lead={<CalendarDays className="size-4 text-ink-3" />} trail="From a call">
                <span className="text-[14px] text-ink">{ev.title}</span>
                {ev.meeting_id != null && (
                  <div className="mt-1">
                    <SourceLink meetingId={ev.meeting_id} meetingTitle="Source call" />
                  </div>
                )}
              </Row>
            ))}
            {data.processedToday.map((m) => (
              <MeetingRow key={`m-${m.id}`} m={m} />
            ))}
            {todayPromises.length + followUps.length + (data.events.data?.length ?? 0) + data.processedToday.length === 0 && (
              <MutedRow>Nothing due today.</MutedRow>
            )}
          </Group>

          {/* WAITING ON THEM */}
          <Group label="Waiting on them" count={waitingTotal}>
            {waitingRows.length === 0 ? (
              <MutedRow>Nobody owes you anything right now.</MutedRow>
            ) : (
              waitingShown.map((p) => (
                <Row
                  key={p.id}
                  rowKey={`p-${p.id}`}
                  active={active === `p-${p.id}`}
                  onSelect={() => select(`p-${p.id}`, p.contact_id)}
                  lead={<Avatarish name={p.contact_name ?? "?"} size={24} />}
                  trail={<DueText p={p} />}
                  actions={
                    <RowButton icon={BellRing} onClick={() => openNudge(p)}>
                      Nudge
                    </RowButton>
                  }
                >
                  <PromiseText p={p} />
                  <PromiseMeta p={p} />
                </Row>
              ))
            )}
            <ShowMore open={waitingOpen} hidden={waitingRows.length - waitingShown.length} onClick={() => setWaitingOpen((v) => !v)} />
          </Group>

          {/* NUDGES */}
          {nudges.length > 0 && (
            <Group label="Nudges">
              {nudges.map((n) => (
                <Row
                  key={n.key}
                  rowKey={n.key}
                  active={false}
                  onSelect={() => (n.contactId != null ? openContact(n.contactId) : n.link && navigate(n.link))}
                  lead={<Sparkles className="size-4 text-ink-3" />}
                  trail={
                    n.link ? (
                      <Link to={n.link} onClick={(e) => e.stopPropagation()} className="text-ink-3 no-underline hover:text-ink hover:underline">
                        Open
                      </Link>
                    ) : undefined
                  }
                >
                  <span className="text-[14px] leading-snug text-ink-2">
                    {n.before}{" "}
                    {n.name && (
                      <PersonChip contactId={n.contactId} name={n.name} avatar={false} className="text-[14px] font-semibold text-ink" />
                    )}{" "}
                    {n.after}
                  </span>
                </Row>
              ))}
            </Group>
          )}

          {/* YESTERDAY */}
          {data.yesterday.length > 0 && (
            <Group label={yesterdayLabel}>
              {data.yesterday.map((m) => (
                <MeetingRow key={m.id} m={m} />
              ))}
            </Group>
          )}

          {/* Bottom cards */}
          <div className="mt-9 grid gap-3 md:grid-cols-2">
            <Link
              to="/brief"
              className="dark group block rounded-[14px] border border-hairline bg-surface p-4 text-ink no-underline shadow-soft"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-[15px] font-medium">
                  <Sun className="size-4 text-ink-3" /> Daily brief
                </span>
                <span className="text-[12px] text-ink-3 group-hover:text-ink">Open</span>
              </div>
              {brief.content ? (
                <>
                  <p className="num mt-2 text-[12.5px] text-ink-3">
                    {brief.content.blockers.length} blockers, {brief.content.today.length} call{brief.content.today.length === 1 ? "" : "s"} today,{" "}
                    {brief.content.follow_ups.length} follow-up{brief.content.follow_ups.length === 1 ? "" : "s"}, {brief.content.going_cold.length} going cold
                  </p>
                  <ul className="mt-2 flex flex-col">
                    {brief.content.blockers.slice(0, 2).map((l, i) => (
                      <BriefLineItem key={i} line={{ ...l, link: null }} compact />
                    ))}
                  </ul>
                </>
              ) : (
                <Skeleton className="mt-3 h-12 w-full" />
              )}
            </Link>
            <WeekCard meetings={meetings} lateTotal={lateTotal} />
          </div>

          <p className="mt-6 hidden items-center gap-1.5 text-[11.5px] text-ink-3 md:flex">
            <Kbd>j</Kbd> <Kbd>k</Kbd> move <Kbd>e</Kbd> done <Kbd>s</Kbd> snooze <Kbd>enter</Kbd> open
          </p>
        </div>
      )}

      <SnoozeDialog
        open={snoozing != null}
        title={snoozing?.text}
        onClose={() => setSnoozing(null)}
        onPick={(date) => {
          if (snoozing) actions.snooze(snoozing, date);
          setSnoozing(null);
        }}
      />
      <DraftDialog
        open={nudgeState != null}
        onOpenChange={(o) => !o && setNudgeState(null)}
        title="Nudge"
        task={nudgeState?.task}
        draft={nudgeState?.draft}
        loading={nudgeState?.loading}
        error={nudgeState?.error ? `Could not draft the nudge: ${nudgeState.error}` : null}
        closeTaskOnSend={false}
      />
    </div>
  );
};

HomePage.path = "/";

/* ---------- small rows and cards ---------- */

const DueText = ({ p }: { p: PromiseRow }) => {
  if (!p.due_date) return <span>No date</span>;
  const late = p.days_late > 0;
  return (
    <span className={cn("num", late && "font-semibold text-brand-red")}>
      {late ? `${p.days_late}d late` : shortDate(p.due_date)}
    </span>
  );
};

const MeetingRow = ({ m }: { m: MeetingListItem }) => {
  const navigate = useNavigate();
  const counts = [
    m.nb_promises ? `${m.nb_promises} promise${m.nb_promises === 1 ? "" : "s"}` : null,
    m.nb_upsell ? `${m.nb_upsell} upsell` : null,
  ].filter(Boolean);
  const who = (m.participants ?? []).filter((p) => p.contact_id != null);
  return (
    <div
      data-row-key={`m-${m.id}`}
      onClick={() => navigate(`/meetings/${m.id}/show`)}
      className="group flex cursor-pointer items-start gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-hover"
    >
      <div className="flex w-9 shrink-0 justify-center pt-0.5">
        {who[0] ? <Avatarish name={who[0].name} size={24} /> : <Video className="size-4 text-ink-3" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{m.title}</span>
          <ScorePill score={m.score} />
        </div>
        {m.summary_en?.one_liner && !m.is_private && (
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-3">{m.summary_en.one_liner}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[12px] text-ink-3">
          {counts.length > 0 && <span className="num">{counts.join(", ")}</span>}
          <Link
            to={`/meetings/${m.id}/show?tab=recap`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-11 items-center text-accent-ink no-underline hover:underline md:h-auto"
          >
            Open recap
          </Link>
        </div>
      </div>
      <span className="num shrink-0 pt-0.5 text-[12px] text-ink-3">{timeOfDay(m.started_at)}</span>
    </div>
  );
};

const WeekCard = ({ meetings, lateTotal }: { meetings: MeetingListItem[]; lateTotal: number }) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
  const week = meetings.filter(
    (m) => m.status !== "scheduled" && m.started_at && new Date(m.started_at) >= start,
  );
  const minutes = week.reduce((a, m) => a + (m.duration_min ?? 0), 0);
  const promises = week.reduce((a, m) => a + (m.nb_promises ?? 0), 0);
  const scored = week.filter((m) => m.score != null);
  const best = [...scored].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  const stats = [
    { label: "Calls", value: String(week.length) },
    { label: "Hours", value: (minutes / 60).toFixed(1) },
    { label: "Promises made", value: String(promises) },
    { label: "Late", value: String(lateTotal), late: lateTotal > 0 },
  ];
  return (
    <Link
      to="/digest"
      className="group block rounded-[14px] border border-hairline bg-surface p-4 no-underline shadow-soft transition-colors hover:bg-hover"
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <CalendarDays className="size-4 text-ink-3" /> This week
        </span>
        <span className="text-[12px] text-ink-3 group-hover:text-ink">Digest</span>
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2">
        {stats.map((s) => (
          <div key={s.label}>
            <dd className={cn("num text-[20px] font-semibold tracking-tight", s.late ? "text-brand-red" : "text-ink")}>
              {s.value}
            </dd>
            <dt className="text-[11px] text-ink-3">{s.label}</dt>
          </div>
        ))}
      </dl>
      {best && (
        <p className="mt-3 line-clamp-1 text-[12.5px] text-ink-3">
          Best call: <span className="text-ink-2">{best.title}</span> <ScorePill score={best.score} />
        </p>
      )}
    </Link>
  );
};
