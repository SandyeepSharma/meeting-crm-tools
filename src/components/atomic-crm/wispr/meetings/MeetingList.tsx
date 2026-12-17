// Meetings list (PRD 7.4): table on desktop, cards on phone, filters, saved views, bulk actions.
import { Archive, ArchiveRestore, Lock, Plus, RefreshCw, SlidersHorizontal, Upload, X } from "lucide-react";
import type { Identifier } from "ra-core";
import { useGetList, useNotify } from "ra-core";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../../root/ConfigurationContext";
import type { Company, Sale } from "../../types";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi } from "../ai/aiClient";
import { shortDate, timeOfDay, todayIso } from "../shared/dates";
import { Avatarish, EmptyState, PageHeader, ScorePill } from "../shared/ui";
import type { Folder, MeetingListItem } from "../types";
import { MyFilters } from "../filters/MyFilters";
import { bodyToFilter, meetingFields, sameFilter, type SavedFilterBody } from "../filters/filterBuilder";
import { RowArchiveButton, useArchiveMeetings } from "./archive";
import { BulkFolderControls, RowFolderPill, useFolders } from "./folders";
import { FoldersTab } from "./FoldersTab";
import { languageLabel, typeLabel } from "./meetingUtils";
import { Btn, MeetingStatusCell, NativeSelect } from "./parts";

type Filters = {
  from: string;
  to: string;
  type: string;
  company: string;
  owner: string;
  folder: string;
  late: boolean;
  scoreMin: string;
  scoreMax: string;
};

const EMPTY: Filters = {
  from: "",
  to: "",
  type: "",
  company: "",
  owner: "",
  folder: "",
  late: false,
  scoreMin: "",
  scoreMax: "",
};

type SavedView = "client_week" | "no_next_step" | "no_price";

const SAVED_VIEWS: { key: SavedView; label: string }[] = [
  { key: "client_week", label: "Client calls this week" },
  { key: "no_next_step", label: "Calls with no next step" },
  { key: "no_price", label: "Calls where price never came up" },
];

const weekStart = () => {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Monday
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - day);
  return d.toISOString();
};

export const MeetingList = () => {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [view, setView] = useState<SavedView | null>(null);
  const [selected, setSelected] = useState<Identifier[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [tab, setTab] = useState<"all" | "folders">("all");
  const [showArchived, setShowArchived] = useState(false);
  // Conditions from a saved or new "My filter" (T29), already turned into list filter keys.
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const { wispr } = useConfigurationContext();
  const navigate = useNavigate();
  const notify = useNotify();

  // Real table columns are filtered on the server; computed ones in the browser.
  const serverFilter = useMemo(() => {
    const f: Record<string, unknown> = {};
    if (filters.from) f["started_at@gte"] = new Date(filters.from).toISOString();
    if (filters.to)
      f["started_at@lte"] = new Date(`${filters.to}T23:59:59`).toISOString();
    if (filters.type) f.meeting_type = filters.type;
    if (filters.company) f.company_id = filters.company;
    if (filters.owner) f.owner_sales_id = filters.owner;
    return { ...f, ...custom, ...(showArchived ? { archived: true } : {}) };
  }, [filters, custom, showArchived]);

  const { data, isPending, refetch } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "started_at", order: "DESC" },
    filter: serverFilter,
  });
  const { data: companies } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "name", order: "ASC" },
  });
  const { data: sales } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 100 },
  });
  const { folders } = useFolders();

  const rows = useMemo(() => {
    let r = data ?? [];
    if (filters.folder)
      r = r.filter((m) => (m.folder_ids ?? []).some((x) => String(x) === filters.folder));
    if (filters.late) r = r.filter((m) => m.nb_late > 0);
    if (filters.scoreMin)
      r = r.filter((m) => (m.score ?? -1) >= Number(filters.scoreMin));
    if (filters.scoreMax)
      r = r.filter((m) => m.score != null && m.score <= Number(filters.scoreMax));
    if (view === "client_week") {
      const ws = weekStart();
      r = r.filter(
        (m) => m.meeting_type === "client-call" && (m.started_at ?? "") >= ws,
      );
    }
    if (view === "no_next_step")
      r = r.filter(
        (m) => m.status !== "scheduled" && !m.is_private && m.next_step_locked !== true,
      );
    if (view === "no_price")
      r = r.filter(
        (m) => m.status !== "scheduled" && !m.is_private && m.price_discussed !== true,
      );
    return r;
  }, [data, filters, view]);

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) =>
    setFilters((f) => ({ ...f, [k]: v }));
  const anyFilter =
    view != null ||
    showArchived ||
    Object.keys(custom).length > 0 ||
    JSON.stringify(filters) !== JSON.stringify(EMPTY);
  const archiveSelected = useArchiveMeetings(() => {
    setSelected([]);
    refetch();
  });

  const toggle = (id: Identifier) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));

  const reprocess = async () => {
    const ids = selected;
    try {
      await Promise.all(
        ids.map((id) => callAi({ action: "process_meeting", meeting_id: id, force: true })),
      );
      notify(`Re-processing ${ids.length} meeting${ids.length > 1 ? "s" : ""}`, {
        type: "info",
      });
      setSelected([]);
      refetch();
    } catch (e) {
      notify(`Could not start processing: ${(e as Error).message}`, { type: "error" });
    }
  };

  const markPrivate = async () => {
    const { error } = await getSupabaseClient().rpc("set_meetings_private", { p_ids: selected, p_private: true });
    if (error) return notify(error.message, { type: "error" });
    notify(`${selected.length} marked private. Find them in Private.`, { type: "info" });
    setSelected([]);
    refetch();
  };

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHeader
        className="mb-0"
        title="Meetings"
        subtitle={
          isPending
            ? "Loading"
            : `${rows.length} meeting${rows.length === 1 ? "" : "s"}${anyFilter ? " match" : ""}`
        }
        actions={
          <Btn variant="primary" onClick={() => navigate("/meetings/import")}>
            <Upload /> Import transcript
          </Btn>
        }
      />

      <div className="flex gap-1 border-b border-hairline" role="tablist" aria-label="Meetings view">
        {([["all", "All meetings"], ["folders", "Folders"]] as const).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "-mb-px h-9 border-b-2 px-3 text-[13px] font-medium transition-colors max-md:h-11",
              tab === k ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "folders" ? (
        <FoldersTab
          onOpen={(id) => {
            set("folder", id);
            setShowFilters(true);
            setTab("all");
          }}
          onOpenArchived={() => {
            setShowArchived(true);
            setShowFilters(true);
            setTab("all");
          }}
        />
      ) : (
      <>
      <MyFilters
        resource="meetings"
        layout="inline"
        fields={meetingFields}
        current={{ values: serverFilter }}
        isActive={(body: SavedFilterBody) => sameFilter(custom, bodyToFilter(meetingFields, body))}
        onApply={(body) => {
          setFilters(EMPTY);
          setView(null);
          setShowArchived(false);
          setCustom(bodyToFilter(meetingFields, body));
        }}
      />

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saved views">
        {SAVED_VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={view === v.key}
            onClick={() => setView(view === v.key ? null : v.key)}
            className={cn(
              "h-7 rounded-full border px-3 text-[12px] font-medium transition-colors max-md:h-9",
              view === v.key
                ? "border-ink bg-ink text-page"
                : "border-border bg-surface text-ink-2 hover:bg-hover",
            )}
          >
            {v.label}
          </button>
        ))}
        <button
          type="button"
          aria-expanded={showFilters}
          onClick={() => setShowFilters((x) => !x)}
          className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-surface px-3 text-[12px] font-medium text-ink-2 md:hidden"
        >
          <SlidersHorizontal className="size-3.5" /> Filters
        </button>
      </div>

      <div
        className={cn(
          "flex-wrap items-end gap-2 text-[12px] text-ink-3 md:flex",
          showFilters ? "flex" : "hidden",
        )}
      >
        <label className="flex flex-col gap-1">
          From
          <input
            type="date"
            value={filters.from}
            onChange={(e) => set("from", e.target.value)}
            max={filters.to || undefined}
            className="h-8 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink max-md:h-11 max-md:text-[16px]"
          />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input
            type="date"
            value={filters.to}
            onChange={(e) => set("to", e.target.value)}
            className="h-8 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink max-md:h-11 max-md:text-[16px]"
          />
        </label>
        <label className="flex flex-col gap-1">
          Type
          <NativeSelect value={filters.type} onChange={(e) => set("type", e.target.value)}>
            <option value="">All types</option>
            {(wispr?.meetingTypes ?? []).map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          Company
          <NativeSelect
            value={filters.company}
            onChange={(e) => set("company", e.target.value)}
            className="max-w-[180px]"
          >
            <option value="">All companies</option>
            {(companies ?? []).map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          Taken by
          <NativeSelect value={filters.owner} onChange={(e) => set("owner", e.target.value)}>
            <option value="">Anyone</option>
            {(sales ?? []).map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.first_name} {s.last_name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          Folder
          <NativeSelect
            value={filters.folder}
            onChange={(e) => set("folder", e.target.value)}
            className="max-w-[160px]"
          >
            <option value="">All folders</option>
            {folders.map((f) => (
              <option key={f.id} value={String(f.id)}>
                {f.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          Score
          <span className="flex items-center gap-1">
            <input
              inputMode="numeric"
              placeholder="0"
              value={filters.scoreMin}
              onChange={(e) => set("scoreMin", e.target.value.replace(/\D/g, ""))}
              className="num h-8 w-12 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink max-md:h-11 max-md:text-[16px]"
              aria-label="Minimum score"
            />
            to
            <input
              inputMode="numeric"
              placeholder="100"
              value={filters.scoreMax}
              onChange={(e) => set("scoreMax", e.target.value.replace(/\D/g, ""))}
              className="num h-8 w-12 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink max-md:h-11 max-md:text-[16px]"
              aria-label="Maximum score"
            />
          </span>
        </label>
        <label className="flex h-8 items-center gap-1.5 text-[12.5px] text-ink-2 max-md:h-11">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="size-3.5 accent-[var(--ink)]"
          />
          Show archived
        </label>
        <label className="flex h-8 items-center gap-1.5 text-[12.5px] text-ink-2 max-md:h-11">
          <input
            type="checkbox"
            checked={filters.late}
            onChange={(e) => set("late", e.target.checked)}
            className="size-3.5 accent-[var(--ink)]"
          />
          Has late promises
        </label>
        {anyFilter && (
          <Btn
            variant="quiet"
            size="sm"
            onClick={() => {
              setFilters(EMPTY);
              setView(null);
              setCustom({});
              setShowArchived(false);
            }}
          >
            <X /> Clear
          </Btn>
        )}
      </div>

      {selected.length > 0 && (
        <div className="rise-in flex flex-wrap items-center gap-2 rounded-[12px] border border-hairline bg-hover px-3 py-2 text-[12.5px]">
          <span className="num font-semibold text-ink">{selected.length} selected</span>
          <Btn size="sm" onClick={reprocess}>
            <RefreshCw /> Re-process
          </Btn>
          <Btn size="sm" onClick={markPrivate}>
            <Lock /> Mark private
          </Btn>
          <BulkFolderControls
            selectedMeetings={(data ?? []).filter((m) => selected.includes(m.id))}
            onDone={() => {
              setSelected([]);
              refetch();
            }}
          />
          <Btn
            size="sm"
            onClick={() => archiveSelected((data ?? []).filter((m) => selected.includes(m.id)), !showArchived)}
          >
            {showArchived ? <ArchiveRestore /> : <Archive />} {showArchived ? "Unarchive" : "Archive"}
          </Btn>
          <Btn size="sm" variant="quiet" onClick={() => setSelected([])}>
            Cancel
          </Btn>
        </div>
      )}

      {isPending ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={anyFilter ? "No meetings match" : "No meetings yet"}
          body={
            anyFilter
              ? "Try another saved view or clear the filters."
              : "Connect Wispr Flow or import a transcript to fill your CRM."
          }
          action={
            anyFilter ? undefined : (
              <Btn variant="primary" onClick={() => navigate("/meetings/import")}>
                <Plus /> Import a transcript
              </Btn>
            )
          }
        />
      ) : (
        <>
          <MeetingTable
            rows={rows}
            selected={selected}
            toggle={toggle}
            allSelected={allSelected}
            toggleAll={() =>
              setSelected(allSelected ? [] : rows.map((r) => r.id))
            }
            types={wispr?.meetingTypes}
            folders={folders}
            refetch={refetch}
          />
          <MeetingCards rows={rows} selected={selected} toggle={toggle} types={wispr?.meetingTypes} folders={folders} refetch={refetch} />
        </>
      )}
      </>
      )}
    </div>
  );
};

const Participants = ({ m, max = 4 }: { m: MeetingListItem; max?: number }) => {
  const others = (m.participants ?? []).filter((p) => p.role !== "self");
  return (
    <span className="flex items-center">
      {others.slice(0, max).map((p, i) => (
        <span key={p.id} className={cn("rounded-full ring-2 ring-surface", i > 0 && "-ml-1.5")}>
          <Avatarish name={p.name} size={22} />
        </span>
      ))}
      {others.length > max && (
        <span className="num ml-1 text-[11px] text-ink-3">+{others.length - max}</span>
      )}
    </span>
  );
};

const Promises = ({ m }: { m: MeetingListItem }) =>
  m.nb_promises ? (
    <span
      className={cn(
        "num text-[12.5px]",
        m.nb_late > 0 ? "font-semibold text-brand-red" : "text-ink-2",
      )}
      title={m.nb_late > 0 ? `${m.nb_late} late` : undefined}
    >
      {m.nb_promises}
      {m.nb_late > 0 && <span className="ml-1 text-[11px]">({m.nb_late} late)</span>}
    </span>
  ) : (
    <span className="text-ink-3">0</span>
  );

const folderNames = (m: MeetingListItem, folders: Folder[]) =>
  folders
    .filter((f) => (m.folder_ids ?? []).some((x) => String(x) === String(f.id)))
    .map((f) => f.name)
    .join(", ");

const isUpcoming = (m: MeetingListItem) => (m.started_at ?? "") > new Date().toISOString();

const MeetingTable = ({
  rows,
  selected,
  toggle,
  allSelected,
  toggleAll,
  types,
  folders,
  refetch,
}: {
  rows: MeetingListItem[];
  selected: Identifier[];
  toggle: (id: Identifier) => void;
  allSelected: boolean;
  toggleAll: () => void;
  types?: { value: string; label: string }[];
  folders: Folder[];
  refetch: () => void;
}) => {
  const navigate = useNavigate();
  const today = todayIso();
  return (
    <div className="hidden overflow-hidden rounded-[14px] border border-hairline bg-surface md:block">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-hairline text-left">
            <th className="w-9 py-2 pl-3">
              <input
                type="checkbox"
                aria-label="Select all"
                checked={allSelected}
                onChange={toggleAll}
                className="size-3.5 accent-[var(--ink)]"
              />
            </th>
            {["When", "Title", "Company", "People", "Type", "Folder", "Lang", "Min", "Score", "Promises", "Status", ""].map(
              (h) => (
                <th key={h} className="eyebrow px-2 py-2 font-semibold">
                  {h}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((m, i) => {
            const isToday = m.started_at?.slice(0, 10) === today;
            return (
              <tr
                key={m.id}
                onClick={() => navigate(`/meetings/${m.id}/show`)}
                className="group rise-in cursor-pointer border-b border-hairline last:border-0 hover:bg-hover"
                style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
              >
                <td className="py-2.5 pl-3" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${m.title}`}
                    checked={selected.includes(m.id)}
                    onChange={() => toggle(m.id)}
                    className="size-3.5 accent-[var(--ink)]"
                  />
                </td>
                <td className="num whitespace-nowrap px-2 text-ink-2">
                  <div className={cn(isToday && "font-semibold text-ink")}>
                    {isToday ? "Today" : shortDate(m.started_at)}
                  </div>
                  <div className="text-[11.5px] text-ink-3">{timeOfDay(m.started_at)}</div>
                </td>
                <td className="max-w-[230px] px-2">
                  <Link
                    to={`/meetings/${m.id}/show`}
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1.5 font-medium text-ink no-underline hover:underline"
                  >
                    {m.is_private && <Lock className="size-3 shrink-0 text-ink-3" aria-label="Private" />}
                    <span className="truncate">{m.title}</span>
                  </Link>
                  {!m.is_private && m.summary_en?.one_liner && (
                    <div className="truncate text-[11.5px] text-ink-3">{m.summary_en.one_liner}</div>
                  )}
                </td>
                <td className="max-w-[120px] truncate px-2 text-ink-2">{m.company_name ?? ""}</td>
                <td className="px-2">
                  <Participants m={m} />
                </td>
                <td className="whitespace-nowrap px-2 text-ink-2">
                  {typeLabel(m.meeting_type, types)}
                </td>
                <td className="max-w-[130px] truncate px-2 text-ink-3" title={folderNames(m, folders)}>
                  {folderNames(m, folders)}
                </td>
                <td className="whitespace-nowrap px-2 text-ink-3">{languageLabel(m.language)}</td>
                <td className="num px-2 text-ink-3">{m.duration_min ?? ""}</td>
                <td className="px-2">
                  <ScorePill score={m.is_private ? null : m.score} />
                </td>
                <td className="px-2">
                  <Promises m={m} />
                </td>
                <td className="px-2 pr-3">
                  <MeetingStatusCell m={isUpcoming(m) && m.status !== "processing" ? { ...m, status: "scheduled" } : m} />
                </td>
                <td className="px-1 pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <span className="inline-flex items-center gap-1">
                    <RowFolderPill
                      meeting={m}
                      refetch={refetch}
                      compact
                      className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
                    />
                    <RowArchiveButton
                      meeting={m}
                      refetch={refetch}
                      className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                    />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const MeetingCards = ({
  rows,
  selected,
  toggle,
  types,
  folders,
  refetch,
}: {
  rows: MeetingListItem[];
  selected: Identifier[];
  toggle: (id: Identifier) => void;
  types?: { value: string; label: string }[];
  folders: Folder[];
  refetch: () => void;
}) => (
  <ul className="flex flex-col gap-2 md:hidden">
    {rows.map((m) => (
      <li
        key={m.id}
        className="flex flex-wrap gap-x-3 gap-y-1 rounded-[14px] border border-hairline bg-surface p-3"
      >
        {/* The label grows the tap area to 44px without growing the box. */}
        <label className="-m-3 -mr-1 grid size-11 shrink-0 place-items-center self-start">
          <input
            type="checkbox"
            aria-label={`Select ${m.title}`}
            checked={selected.includes(m.id)}
            onChange={() => toggle(m.id)}
            className="size-4 accent-[var(--ink)]"
          />
        </label>
        <Link
          to={`/meetings/${m.id}/show`}
          className="flex min-w-0 flex-1 flex-col gap-1.5 text-ink no-underline"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              {m.is_private && <Lock className="size-3 shrink-0 text-ink-3" />}
              <span className="truncate">{m.title}</span>
            </span>
            <ScorePill score={m.is_private ? null : m.score} />
          </div>
          <div className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
            <span>
              {shortDate(m.started_at)}, {timeOfDay(m.started_at)}
            </span>
            {m.duration_min ? <span>{m.duration_min} min</span> : null}
            {m.company_name && <span className="text-ink-2">{m.company_name}</span>}
            {m.meeting_type && <span>{typeLabel(m.meeting_type, types)}</span>}
            {folderNames(m, folders) && <span>{folderNames(m, folders)}</span>}
          </div>
          {!m.is_private && m.summary_en?.one_liner && (
            <p className="line-clamp-2 text-[12.5px] text-ink-2">{m.summary_en.one_liner}</p>
          )}
          <div className="flex items-center justify-between gap-2">
            <Participants m={m} max={5} />
            <span className="flex items-center gap-2 text-[12px]">
              {m.nb_promises > 0 && (
                <span className="text-ink-3">
                  Promises <Promises m={m} />
                </span>
              )}
              <MeetingStatusCell m={isUpcoming(m) && m.status !== "processing" ? { ...m, status: "scheduled" } : m} />
            </span>
          </div>
        </Link>
        <div className="flex w-full justify-end gap-1.5">
          <RowFolderPill meeting={m} refetch={refetch} />
          <RowArchiveButton meeting={m} refetch={refetch} />
        </div>
      </li>
    ))}
  </ul>
);
