// Action items (PRD 7.3): the two-way promise ledger. Reads promise_ledger (names, days late),
// writes tasks.
import type { Identifier } from "ra-core";
import { useGetIdentity, useGetList } from "ra-core";
import { FileCheck2, Plus, RotateCcw, Search, SlidersHorizontal, Sparkles, UserRoundCog } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { PromiseRow, Sale, TaskDirection } from "../../types";
import { useRightPane } from "../layout/RightPaneContext";
import { useWorkspaceMode } from "../layout/useWorkspaceMode";
import { daysLate, daysUntil, shortDate } from "../shared/dates";
import {
  Avatarish,
  DueBadge,
  EmptyState,
  EvidenceHover,
  Kbd,
  PageHeader,
  PriorityFlag,
  SourceLink,
} from "../shared/ui";
import { DraftDialog } from "./DraftDialog";
import { NewActionItemDialog } from "./NewActionItemDialog";
import { SnoozeDialog } from "./SnoozeDialog";
import { DoneCircle, PersonChip, RowButton } from "./PromiseBits";
import { usePromiseActions } from "./promiseActions";
import { useRowKeys } from "./useRowKeys";

type Tab = "i_owe" | "they_owe" | "team" | "all" | "done" | "snoozed";
type GroupBy = "due" | "person" | "company" | "meeting";
type DueFilter = "" | "late" | "today" | "week" | "none";
type StatusFilter = "active" | "open" | "ready_for_review" | "snoozed" | "done" | "all";

const TABS: { key: Tab; label: string }[] = [
  { key: "i_owe", label: "I owe" },
  { key: "they_owe", label: "Waiting on them" },
  { key: "team", label: "Team" },
  { key: "all", label: "All mine" },
  { key: "done", label: "Done" },
  { key: "snoozed", label: "Snoozed" },
];

const LOG_TABS: Tab[] = ["done", "snoozed"];

const tabFilter = (tab: Tab): Record<string, unknown> =>
  tab === "all"
    ? { "direction@neq": "they_owe" }
    : tab === "done"
      ? { "status@in": "(done,dropped)" }
      : tab === "snoozed"
        ? { status: "snoozed" }
        : { direction: tab };

const closedLabel = (p: PromiseRow) =>
  `${p.status === "dropped" ? "Dismissed" : "Done"} ${shortDate(p.done_date ?? p.updated_at)}`;

const DUE_ORDER = ["Late", "Today", "This week", "Later", "No date"];

const dueBucket = (p: PromiseRow) => {
  if (!p.due_date) return "No date";
  if (daysLate(p.due_date, p.status) > 0) return "Late";
  const until = daysUntil(p.due_date) ?? 0;
  if (until <= 0) return "Today";
  if (until <= 7) return "This week";
  return "Later";
};

const matchesStatus = (p: PromiseRow, s: StatusFilter) =>
  s === "all"
    ? true
    : s === "active"
      ? p.status === "open" || p.status === "ready_for_review"
      : p.status === s;

const matchesDue = (p: PromiseRow, d: DueFilter) => {
  if (!d) return true;
  const b = dueBucket(p);
  if (d === "late") return b === "Late";
  if (d === "today") return b === "Today";
  if (d === "week") return b === "Today" || b === "This week";
  return b === "No date";
};

const Filter = ({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) => (
  <label className="relative inline-flex">
    <span className="sr-only">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-11 max-w-[170px] appearance-none truncate rounded-full border px-3 pr-3 text-[16px] outline-none focus:border-accent-ink md:h-8 md:text-[12.5px]",
        value && value !== "active" && value !== "due"
          ? "border-accent-ink/40 bg-hover text-ink"
          : "border-border bg-surface text-ink-2",
      )}
    >
      {children}
    </select>
  </label>
);

export const ActionItemsPage = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { identity } = useGetIdentity();
  const { openContact } = useRightPane();
  const actions = usePromiseActions();

  const mode = useWorkspaceMode();
  const tabs = TABS.filter((t) => t.key !== "team" || mode === "team");
  const tab = (params.get("tab") as Tab) || "i_owe";
  const isLog = LOG_TABS.includes(tab);
  const [search, setSearch] = useState("");
  const [snoozing, setSnoozing] = useState<PromiseRow | null>(null);
  const [person, setPerson] = useState("");
  const [company, setCompany] = useState("");
  const [priority, setPriority] = useState("");
  const [due, setDue] = useState<DueFilter>((params.get("due") as DueFilter) || "");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [review, setReview] = useState<PromiseRow | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const creating = params.get("new") === "1";

  // The due filter lives in the URL too, so Home's "18 promises late" chip can deep link to it.
  useEffect(() => {
    setDue((params.get("due") as DueFilter) || "");
  }, [params]);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const { data: rows, isPending, error } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 1000 },
    sort: tab === "done" ? { field: "updated_at", order: "DESC" } : { field: "due_date", order: "ASC" },
    filter: tabFilter(tab),
  });
  const { data: sales } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "first_name", order: "ASC" },
  });
  const salesName = (id?: Identifier | null) => {
    const s = sales?.find((x) => String(x.id) === String(id));
    return s ? `${s.first_name} ${s.last_name}`.trim() : null;
  };

  // Personal mode shows my own promises (and what others owe me); Team mode shows everyone's.
  const all = useMemo(
    () =>
      (rows ?? []).filter(
        (p) =>
          mode === "team" ||
          identity?.id == null ||
          p.direction === "they_owe" ||
          p.owner_sales_id == null ||
          String(p.owner_sales_id) === String(identity.id),
      ),
    [rows, mode, identity?.id],
  );
  const people = useMemo(
    () =>
      [...new Map(all.filter((p) => p.contact_id != null).map((p) => [String(p.contact_id), p.contact_name ?? "Unknown"])).entries()].sort(
        (a, b) => a[1].localeCompare(b[1]),
      ),
    [all],
  );
  const companies = useMemo(
    () =>
      [...new Map(all.filter((p) => p.company_id != null).map((p) => [String(p.company_id), p.company_name ?? "Unknown"])).entries()].sort(
        (a, b) => a[1].localeCompare(b[1]),
      ),
    [all],
  );

  const q = search.trim().toLowerCase();
  const filtered = all.filter(
    (p) =>
      (isLog
        ? !q ||
          [p.text, p.contact_name, p.owner_contact_name, p.company_name, p.meeting_title]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
        : matchesStatus(p, status)) &&
      matchesDue(p, due) &&
      (!person || String(p.contact_id) === person) &&
      (!company || String(p.company_id) === company) &&
      (!priority || String(p.priority ?? 2) === priority),
  );

  const groups = useMemo(() => {
    const key = (p: PromiseRow) =>
      groupBy === "due"
        ? dueBucket(p)
        : groupBy === "person"
          ? (p.contact_name ?? "No person")
          : groupBy === "company"
            ? (p.company_name ?? "No company")
            : (p.meeting_title ?? "Added by hand");
    const map = new Map<string, PromiseRow[]>();
    if (isLog) {
      // Log views: newest closed first (snoozed: soonest back first), no grouping.
      const when = (p: PromiseRow) => (tab === "snoozed" ? (p.snoozed_until ?? "") : (p.done_date ?? p.updated_at ?? ""));
      const sorted = [...filtered].sort((a, b) =>
        tab === "snoozed" ? when(a).localeCompare(when(b)) : when(b).localeCompare(when(a)),
      );
      return [[tab === "done" ? "Done and dismissed" : "Snoozed", sorted]] as [string, PromiseRow[]][];
    }
    for (const p of filtered) {
      const k = key(p);
      map.set(k, [...(map.get(k) ?? []), p]);
    }
    const entries = [...map.entries()];
    if (groupBy === "due") entries.sort((a, b) => DUE_ORDER.indexOf(a[0]) - DUE_ORDER.indexOf(b[0]));
    else entries.sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    // Inside a group: late first (oldest first), then by due date.
    for (const [, list] of entries)
      list.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    return entries;
  }, [filtered, groupBy, isLog, tab]);

  const byKey = new Map<string, PromiseRow>();
  groups.forEach(([, list]) => list.forEach((p) => byKey.set(String(p.id), p)));
  const { active, setActive } = useRowKeys([...byKey.keys()], {
    onDone: (k) => {
      const p = byKey.get(k);
      if (!p) return;
      if (p.status === "done") actions.reopen(p);
      else actions.markDone(p);
    },
    onSnooze: (k) => {
      const p = byKey.get(k);
      if (p) setSnoozing(p);
    },
    onOpen: (k) => {
      const p = byKey.get(k);
      if (!p) return;
      if (p.status === "ready_for_review") setReview(p);
      else if (p.contact_id != null) openContact(p.contact_id);
      else if (p.meeting_id != null) navigate(`/meetings/${p.meeting_id}/show`);
    },
  });

  const lateCount = all.filter(
    (p) => p.direction !== "they_owe" && dueBucket(p) === "Late" && p.status === "open",
  ).length;
  const anyFilter = person || company || priority || due || status !== "active";

  const ownerName = (p: PromiseRow) =>
    p.direction === "they_owe"
      ? (p.owner_contact_name ?? p.contact_name ?? "Them")
      : (salesName(p.owner_sales_id ?? p.sales_id) ?? identity?.fullName ?? "You");

  return (
    <div className="mx-auto max-w-[980px]">
      <PageHeader
        title="Promises"
        subtitle={
          <span className="num">
            Things promised on calls: what you owe and what people owe you. {filtered.length} shown
            {lateCount > 0 && (
              <>
                , <span className="font-semibold text-brand-red">{lateCount} late</span>
              </>
            )}
          </span>
        }
        actions={
          <button
            type="button"
            onClick={() => setParam("new", "1")}
            className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-page hover:opacity-90 md:h-9"
          >
            <Plus className="size-4" /> New action item
          </button>
        }
      />

      {/* Tabs */}
      <div className="mb-3 flex gap-1 overflow-x-auto" role="tablist" aria-label="Who owes it">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setParam("tab", t.key === "i_owe" ? null : t.key)}
            className={cn(
              "h-11 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors md:h-8",
              tab === t.key ? "bg-hover text-ink ring-1 ring-border" : "text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters: always shown on desktop, behind a toggle on phone */}
      <button
        type="button"
        onClick={() => setFiltersOpen((v) => !v)}
        aria-expanded={filtersOpen}
        className="mb-3 inline-flex h-11 items-center gap-1.5 rounded-full border border-border px-3.5 text-[13px] font-medium text-ink-2 md:hidden"
      >
        <SlidersHorizontal className="size-3.5" />
        Filters{anyFilter ? " (on)" : ""}
      </button>
      <div className={cn("mb-5 flex-wrap items-center gap-2 md:flex", filtersOpen ? "flex" : "hidden")}>
        <Filter label="Person" value={person} onChange={setPerson}>
          <option value="">Person</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </Filter>
        <Filter label="Company" value={company} onChange={setCompany}>
          <option value="">Company</option>
          {companies.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </Filter>
        <Filter label="Priority" value={priority} onChange={setPriority}>
          <option value="">Priority</option>
          <option value="1">P1</option>
          <option value="2">P2</option>
          <option value="3">P3</option>
        </Filter>
        <Filter label="Due" value={due} onChange={(v) => { setDue(v as DueFilter); setParam("due", v || null); }}>
          <option value="">Due</option>
          <option value="late">Late</option>
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="none">No date</option>
        </Filter>
        {isLog && (
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 size-3.5 text-ink-3" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search closed items"
              aria-label="Search"
              className="h-11 w-[220px] rounded-full border border-border bg-surface pl-8 pr-3 text-[16px] outline-none focus:border-accent-ink md:h-8 md:text-[12.5px]"
            />
          </label>
        )}
        {!isLog && <Filter label="Status" value={status} onChange={(v) => setStatus(v as StatusFilter)}>
          <option value="active">Open and in review</option>
          <option value="open">Open</option>
          <option value="ready_for_review">Ready for review</option>
          <option value="snoozed">Snoozed</option>
          <option value="done">Done</option>
          <option value="all">Any status</option>
        </Filter>}
        {anyFilter && (
          <button
            type="button"
            onClick={() => {
              setPerson(""); setCompany(""); setPriority(""); setDue(""); setStatus("active"); setParam("due", null);
            }}
            className="h-11 px-2 text-[12.5px] text-ink-3 hover:text-ink md:h-8"
          >
            Clear
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-[12.5px] text-ink-3">
          Group by
          <Filter label="Group by" value={groupBy} onChange={(v) => setGroupBy(v as GroupBy)}>
            <option value="due">Due date</option>
            <option value="person">Person</option>
            <option value="company">Company</option>
            <option value="meeting">Meeting</option>
          </Filter>
        </div>
      </div>

      {error ? (
        <EmptyState title="Could not load action items" body={(error as Error).message} />
      ) : isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileCheck2 className="size-6" />}
          title={anyFilter || search ? "Nothing matches these filters" : isLog ? "Nothing here yet" : "No action items here"}
          body={anyFilter ? "Clear the filters to see everything." : "Promises from your calls land here on their own."}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map(([label, list]) => (
            <section key={label} className="rise-in">
              <div className="mb-1 flex items-center gap-2 px-1">
                <span className={cn("eyebrow", label === "Late" && groupBy === "due" && "!text-brand-red")}>{label}</span>
                <span className="num text-[11px] text-ink-3">{list.length}</span>
              </div>
              <div className="divide-y divide-hairline rounded-[14px] border border-hairline bg-surface">
                {list.map((p) => {
                  const busy = actions.busy[String(p.id)];
                  const isActive = active === String(p.id);
                  return (
                    <div
                      key={p.id}
                      data-row-key={String(p.id)}
                      onClick={() => setActive(String(p.id))}
                      className={cn(
                        "group relative flex flex-col gap-2 px-3 py-3 transition-colors first:rounded-t-[14px] last:rounded-b-[14px] hover:bg-hover md:flex-row md:items-center md:gap-3",
                        isActive && "bg-hover ring-1 ring-inset ring-accent-ink/30",
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="pt-0.5">
                          <DoneCircle
                            done={p.status === "done"}
                            busy={busy === "done" || busy === "reopen"}
                            label={p.status === "done" ? "Mark not done" : "Mark done"}
                            onClick={() => (p.status === "done" ? actions.reopen(p) : actions.markDone(p))}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <PriorityFlag priority={p.priority} />
                            <EvidenceHover quote={p.evidence_quote} tsSec={p.evidence_ts_sec} meetingId={p.meeting_id} meetingTitle={p.meeting_title}>
                              <span className={cn("text-[14px] leading-snug text-ink", p.status === "done" && "text-ink-3 line-through")}>
                                {p.text}
                              </span>
                            </EvidenceHover>
                            {p.status === "ready_for_review" && (
                              <span className="rounded-full bg-hover px-2 text-[11px] font-semibold text-accent-ink">Ready for review</span>
                            )}
                            {p.status === "snoozed" && (
                              <span className="rounded-full bg-hover px-2 text-[11px] font-semibold text-ink-3">Snoozed</span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
                            <PersonChip contactId={p.contact_id} name={p.contact_name} />
                            {p.company_name && <span className="truncate">{p.company_name}</span>}
                            <EvidenceHover quote={p.evidence_quote} tsSec={p.evidence_ts_sec} meetingId={p.meeting_id} meetingTitle={p.meeting_title}>
                              <SourceLink meetingId={p.meeting_id} meetingTitle={p.meeting_title} tsSec={p.evidence_ts_sec} />
                            </EvidenceHover>
                            {p.created_by === "user" && !p.meeting_id && <span>Added by hand</span>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 pt-0.5">
                          {isLog ? (
                            <span className="num whitespace-nowrap text-[12px] text-ink-3">
                              {tab === "snoozed" ? `Snoozed until ${shortDate(p.snoozed_until)}` : closedLabel(p)}
                            </span>
                          ) : (
                            <DueBadge due={p.due_date} status={p.status} />
                          )}
                          <span title={`Owner: ${ownerName(p)}`}>
                            <Avatarish name={ownerName(p)} size={20} />
                          </span>
                        </div>
                      </div>
                      <div
                        className={cn(
                          "flex flex-wrap items-center gap-1.5 pl-8 md:pl-0",
                          p.status === "ready_for_review" || isLog
                            ? "md:shrink-0"
                            : cn(
                                // Float over the row's right edge on hover so text keeps the full width.
                                "md:pointer-events-none md:absolute md:right-3 md:top-1/2 md:-translate-y-1/2 md:rounded-lg md:bg-hover md:pl-3 md:opacity-0 md:shadow-[-12px_0_12px_var(--hover)] md:transition-opacity",
                                "md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-within:pointer-events-auto md:focus-within:opacity-100",
                                isActive && "md:pointer-events-auto md:opacity-100",
                              ),
                        )}
                      >
                        {isLog ? (
                          <RowButton icon={RotateCcw} busy={busy === "reopen"} onClick={() => actions.reopen(p)}>
                            {tab === "snoozed" ? "Bring back now" : "Reopen"}
                          </RowButton>
                        ) : p.status === "ready_for_review" ? (
                          <RowButton icon={FileCheck2} onClick={() => setReview(p)} className="border-accent-ink/40 text-accent-ink">
                            Review draft
                          </RowButton>
                        ) : p.status !== "done" ? (
                          <RowButton icon={Sparkles} busy={busy === "ai"} onClick={() => actions.startWithAi(p)}>
                            Start with AI
                          </RowButton>
                        ) : null}
                        {!isLog && p.status !== "done" && (
                          <RowButton busy={busy === "snooze"} onClick={() => setSnoozing(p)} title="Snooze (s)">
                            Snooze
                          </RowButton>
                        )}
                        {!isLog && p.direction !== "they_owe" && <DropdownMenu>
                          <DropdownMenuTrigger
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex h-11 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink md:h-7 md:px-2"
                          >
                            <UserRoundCog className="size-3.5" /> Reassign
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuGroup>
                              <DropdownMenuLabel>Assign to a teammate</DropdownMenuLabel>
                            {(sales ?? []).map((s) => (
                              <DropdownMenuItem
                                key={s.id}
                                onClick={() => actions.reassign(p, s.id, `${s.first_name} ${s.last_name}`.trim())}
                              >
                                <Avatarish name={`${s.first_name} ${s.last_name}`} size={18} />
                                {s.first_name} {s.last_name}
                              </DropdownMenuItem>
                            ))}
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="hidden items-center gap-1.5 text-[11.5px] text-ink-3 md:flex">
            <Kbd>j</Kbd> <Kbd>k</Kbd> move <Kbd>e</Kbd> done <Kbd>s</Kbd> snooze <Kbd>enter</Kbd> open
          </p>
        </div>
      )}

      <NewActionItemDialog
        open={creating}
        onOpenChange={(o) => setParam("new", o ? "1" : null)}
        defaultDirection={(tab === "all" || isLog ? "i_owe" : tab) as TaskDirection}
      />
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
        open={review != null}
        onOpenChange={(o) => !o && setReview(null)}
        title="Review draft"
        task={review}
        draftId={review?.draft_id ?? null}
        showMarkComplete
      />
    </div>
  );
};

ActionItemsPage.path = "/action-items";
