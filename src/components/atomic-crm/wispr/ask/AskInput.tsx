// The big Ask input (PRD 7.12): type @ to mention a person, company or meeting, which also
// sets the scope chips below it (All, person, company, date range, folder).
import {
  ArrowUp,
  Building2,
  CalendarRange,
  Folder as FolderIcon,
  User,
  Video,
  X,
} from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { shortDate, todayIso } from "../shared/dates";
import type { Folder } from "../types";
import type { MentionItem } from "./useAskData";

import { scopeIsEmpty, type AskScopeState, type Picked } from "./askScope";

const KIND_LABEL: Record<MentionItem["kind"], string> = {
  contact: "People",
  company: "Companies",
  meeting: "Meetings",
};
const KIND_ICON = { contact: User, company: Building2, meeting: Video };

/** The @query being typed right before the caret, if any. */
const mentionAt = (text: string, caret: number) => {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const q = before.slice(at + 1);
  if (q.length > 30 || /\n/.test(q) || q.split(" ").length > 3) return null;
  return { start: at, query: q };
};

export const AskInput = ({
  value,
  onChange,
  scope,
  onScope,
  onSubmit,
  busy,
  mentionables,
  folders,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  scope: AskScopeState;
  onScope: (s: AskScopeState) => void;
  onSubmit: () => void;
  busy: boolean;
  mentionables: MentionItem[];
  folders: Folder[];
  autoFocus?: boolean;
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    const groups: MentionItem[] = [];
    for (const kind of ["contact", "company", "meeting"] as const)
      groups.push(
        ...mentionables
          .filter((m) => m.kind === kind && m.label.toLowerCase().includes(q))
          .slice(0, kind === "meeting" ? 3 : 4),
      );
    return groups;
  }, [mention, mentionables]);

  const update = (text: string, caret: number) => {
    onChange(text);
    const m = mentionAt(text, caret);
    setMention(m);
    setActive(0);
    autosize();
  };
  const autosize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  };

  const pick = (item: MentionItem) => {
    if (!mention) return;
    const el = ref.current;
    const caret = el?.selectionStart ?? value.length;
    const next = `${value.slice(0, mention.start)}${item.label} ${value.slice(caret)}`;
    onChange(next);
    setMention(null);
    const picked = { id: item.id, label: item.label };
    if (item.kind === "contact") onScope({ ...scope, contact: picked });
    else if (item.kind === "company") onScope({ ...scope, company: picked });
    else if (item.date) {
      const day = item.date.slice(0, 10);
      onScope({
        ...scope,
        range: { since: day, until: day, label: `${item.label}, ${shortDate(item.date)}` },
      });
    }
    requestAnimationFrame(() => {
      const pos = mention.start + item.label.length + 1;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="relative">
      <div className="rounded-[14px] border border-border bg-surface shadow-soft transition-shadow focus-within:shadow-lift">
        <textarea
          ref={ref}
          autoFocus={autoFocus}
          rows={2}
          value={value}
          onChange={(e) => update(e.target.value, e.target.selectionStart)}
          onKeyDown={(e) => {
            if (mention && matches.length) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => (a + 1) % matches.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a - 1 + matches.length) % matches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(matches[active]);
                return;
              }
              if (e.key === "Escape") {
                setMention(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          onBlur={() => setTimeout(() => setMention(null), 150)}
          placeholder="Ask anything, type @ to mention people, companies, tags or meetings"
          aria-label="Ask a question"
          className="block w-full resize-none bg-transparent px-4 pt-4 text-[16px] leading-6 text-ink outline-none placeholder:text-ink-3 md:text-[15px]"
        />
        <div className="flex items-end justify-between gap-2 px-3 pb-3 pt-1">
          <ScopeChips scope={scope} onScope={onScope} mentionables={mentionables} folders={folders} />
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy || !value.trim()}
            aria-label="Ask"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-page transition-opacity disabled:opacity-30 md:size-9"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>

      {mention && matches.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-[320px] overflow-y-auto rounded-xl border border-hairline bg-surface py-1 shadow-lift"
        >
          {matches.map((m, i) => {
            const Icon = KIND_ICON[m.kind];
            const header = i === 0 || matches[i - 1].kind !== m.kind;
            return (
              <div key={`${m.kind}-${m.id}`}>
                {header && <div className="eyebrow px-3 pb-1 pt-2">{KIND_LABEL[m.kind]}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2.5 px-3 text-left text-[13.5px] text-ink",
                    i === active && "bg-hover",
                  )}
                >
                  <Icon className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                  <span className="truncate">{m.label}</span>
                  {(m.sub || m.date) && (
                    <span className="ml-auto shrink-0 truncate text-[11.5px] text-ink-3">
                      {m.date ? shortDate(m.date) : m.sub}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const chipCls = (on: boolean) =>
  cn(
    "inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors md:h-7 md:px-2.5 md:text-[12px]",
    on
      ? "border-accent-ink/40 bg-hover text-ink"
      : "border-border text-ink-3 hover:bg-hover hover:text-ink",
  );

const ScopeChips = ({
  scope,
  onScope,
  mentionables,
  folders,
}: {
  scope: AskScopeState;
  onScope: (s: AskScopeState) => void;
  mentionables: MentionItem[];
  folders: Folder[];
}) => {
  const all = scopeIsEmpty(scope);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Scope">
      <button
        type="button"
        aria-pressed={all}
        onClick={() => onScope({})}
        className={cn(chipCls(all), all && "border-accent-ink bg-accent-ink text-page hover:bg-accent-ink hover:text-page")}
      >
        All
      </button>
      <PickerChip
        icon={<User className="size-3.5" />}
        empty="Person"
        value={scope.contact}
        items={mentionables.filter((m) => m.kind === "contact")}
        onPick={(v) => onScope({ ...scope, contact: v ?? undefined })}
      />
      <PickerChip
        icon={<Building2 className="size-3.5" />}
        empty="Company"
        value={scope.company}
        items={mentionables.filter((m) => m.kind === "company")}
        onPick={(v) => onScope({ ...scope, company: v ?? undefined })}
      />
      <RangeChip
        value={scope.range}
        onPick={(v) => onScope({ ...scope, range: v ?? undefined })}
      />
      {folders.length > 0 ? (
        <PickerChip
          icon={<FolderIcon className="size-3.5" />}
          empty="Folder"
          value={scope.folder}
          items={folders.map((f) => ({ kind: "meeting", id: f.id, label: f.name }))}
          onPick={(v) => onScope({ ...scope, folder: v ?? undefined })}
        />
      ) : (
        <span className={cn(chipCls(false), "cursor-default opacity-60")} title="No Wispr folders synced yet">
          <FolderIcon className="size-3.5" /> Folder
        </span>
      )}
    </div>
  );
};

const PickerChip = ({
  icon,
  empty,
  value,
  items,
  onPick,
}: {
  icon: ReactNode;
  empty: string;
  value?: Picked;
  items: MentionItem[];
  onPick: (v: Picked | null) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = items
    .filter((i) => i.label.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 30);
  if (value)
    return (
      <span className={chipCls(true)}>
        {icon}
        <span className="truncate">{value.label}</span>
        <button
          type="button"
          onClick={() => onPick(null)}
          aria-label={`Remove ${value.label}`}
          className="-mr-1 grid size-5 place-items-center rounded-full text-ink-3 hover:text-ink"
        >
          <X className="size-3" />
        </button>
      </span>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" className={chipCls(false)} />}>
        {icon}
        {empty}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Find a ${empty.toLowerCase()}`}
          className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[16px] text-ink md:text-[13px]"
        />
        <ul className="max-h-60 overflow-y-auto">
          {list.length === 0 && <li className="px-2 py-2 text-[12.5px] text-ink-3">No matches</li>}
          {list.map((i) => (
            <li key={String(i.id)}>
              <button
                type="button"
                onClick={() => {
                  onPick({ id: i.id, label: i.label });
                  setOpen(false);
                  setQ("");
                }}
                className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[13px] text-ink hover:bg-hover"
              >
                <span className="truncate">{i.label}</span>
                {i.sub && <span className="truncate text-[11px] text-ink-3">{i.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

const PRESETS = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
];

const RangeChip = ({
  value,
  onPick,
}: {
  value?: AskScopeState["range"];
  onPick: (v: AskScopeState["range"] | null) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [since, setSince] = useState(value?.since ?? "");
  const [until, setUntil] = useState(value?.until ?? "");
  if (value)
    return (
      <span className={chipCls(true)}>
        <CalendarRange className="size-3.5" />
        <span className="truncate">{value.label}</span>
        <button
          type="button"
          onClick={() => onPick(null)}
          aria-label="Remove date range"
          className="-mr-1 grid size-5 place-items-center rounded-full text-ink-3 hover:text-ink"
        >
          <X className="size-3" />
        </button>
      </span>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" className={chipCls(false)} />}>
        <CalendarRange className="size-3.5" />
        Date range
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        {PRESETS.map((p) => (
          <button
            key={p.days}
            type="button"
            onClick={() => {
              onPick({ since: todayIso(-p.days), until: todayIso(), label: p.label });
              setOpen(false);
            }}
            className="flex min-h-9 w-full items-center rounded-md px-2 text-left text-[13px] text-ink hover:bg-hover"
          >
            {p.label}
          </button>
        ))}
        <div className="border-t border-hairline pt-2">
          <div className="eyebrow mb-1.5 px-1">Custom</div>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From"
              value={since}
              onChange={(e) => setSince(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-1.5 text-[13px] text-ink"
            />
            <input
              type="date"
              aria-label="To"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-1.5 text-[13px] text-ink"
            />
          </div>
          <button
            type="button"
            disabled={!since && !until}
            onClick={() => {
              onPick({
                since: since || undefined,
                until: until || undefined,
                label: `${since ? shortDate(since) : "Start"} to ${until ? shortDate(until) : "today"}`,
              });
              setOpen(false);
            }}
            className="mt-2 h-9 w-full rounded-lg bg-ink text-[13px] font-medium text-page disabled:opacity-40"
          >
            Use these dates
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
};
