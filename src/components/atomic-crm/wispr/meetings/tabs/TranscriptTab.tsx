// Transcript (PRD 7.5.3): speaker labelled, relabel control, original or English, search,
// coloured highlights for extracted items, `?t=<sec>` jumps to that moment.
import { useRemember } from "../../memory";
import { Languages, Scissors, Search, Tag } from "lucide-react";
import { useNotify, useUpdate } from "ra-core";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { callAi } from "../../ai/aiClient";
import { formatSeconds } from "../../shared/dates";
import { Avatarish, EmptyState } from "../../shared/ui";
import type { Meeting, MeetingParticipant, TranscriptSegment } from "../../types";
import { findQuote, segmentsFromText } from "../meetingUtils";
import { Btn, NativeSelect } from "../parts";
import type { MeetingData } from "../useMeetingData";

type HlKind = "promise" | "hesitation" | "decision" | "upsell";
type HlItem = { kind: HlKind; label: string; quote: string };

const HL_CLASS: Record<HlKind, string> = {
  promise: "decoration-promise text-ink",
  hesitation: "decoration-brand-red text-ink",
  decision: "decoration-ink text-ink",
  upsell: "decoration-good text-ink",
};
const HL_LABEL: Record<HlKind, string> = {
  promise: "Promise",
  hesitation: "Hesitation",
  decision: "Decision",
  upsell: "Upsell",
};

export const TranscriptTab = ({
  meeting,
  data,
  refetch,
}: {
  meeting: Meeting;
  data: MeetingData;
  refetch: () => void;
}) => {
  const notify = useNotify();
  const [params] = useSearchParams();
  const t = params.get("t");
  const quoteParam = params.get("q");
  const [query, setQuery] = useState("");
  const [english, setEnglish] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [splitAt, setSplitAt] = useState<number | null>(null);
  const [splitting, setSplitting] = useState(false);
  const canSplit = !meeting.is_private && !String(meeting.external_id ?? "").includes("#");

  const segments: TranscriptSegment[] = useMemo(
    () =>
      meeting.transcript_segments?.length
        ? meeting.transcript_segments
        : segmentsFromText(meeting.transcript_text),
    [meeting.transcript_segments, meeting.transcript_text],
  );
  const hasEnglish = segments.some((s) => s.text_en);

  const items: HlItem[] = useMemo(() => {
    const out: HlItem[] = [];
    data.tasks.forEach((x) => x.evidence_quote && out.push({ kind: "promise", label: x.text, quote: x.evidence_quote }));
    data.moments
      .filter((m) => ["hesitation", "objection", "anger"].includes(m.kind))
      .forEach((m) => m.evidence_quote && out.push({ kind: "hesitation", label: m.note ?? m.kind, quote: m.evidence_quote }));
    data.decisions.forEach((d) => d.evidence_quote && out.push({ kind: "decision", label: d.text, quote: d.evidence_quote }));
    data.upsell.forEach((u) => u.evidence_quote && out.push({ kind: "upsell", label: u.title, quote: u.evidence_quote }));
    return out;
  }, [data.tasks, data.moments, data.decisions, data.upsell]);

  // speaker label to display name
  const nameFor = (label: string) => {
    const p = data.participants.find((x) => x.speaker_label === label);
    if (!p) return label;
    return p.role === "self" ? "You" : p.display_name;
  };
  const speakers = useMemo(() => [...new Set(segments.map((s) => s.speaker))], [segments]);

  // ?t= scrolls to that moment
  useEffect(() => {
    if ((t == null && !quoteParam) || !segments.length) return;
    const sec = Number(t);
    // no usable timestamps: find the segment that holds the evidence quote
    const timed = segments.some((s) => s.start_sec > 0);
    let idx = 0;
    if (timed && t != null && Number.isFinite(sec)) {
      segments.forEach((s, i) => {
        if (s.start_sec <= sec) idx = i;
      });
    } else if (quoteParam) {
      const at = segments.findIndex((s) => findQuote(s.text, quoteParam) != null);
      if (at >= 0) idx = at;
    }
    const el = rowRefs.current[idx];
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      setFlash(idx);
      const id = setTimeout(() => setFlash(null), 2400);
      return () => clearTimeout(id);
    }
  }, [t, quoteParam, segments]);

  const translate = async () => {
    setTranslating(true);
    try {
      await callAi({ action: "translate_transcript", meeting_id: meeting.id });
      refetch();
      setEnglish(true);
    } catch (e) {
      notify(`Could not translate: ${(e as Error).message}`, { type: "error" });
    } finally {
      setTranslating(false);
    }
  };

  // Two calls recorded as one: cut the transcript before this line. The server finds the line by its text.
  const splitHere = async (i: number) => {
    const snippet = segments[i].text.slice(0, 40);
    const nth = segments.slice(0, i).filter((x) => x.text.slice(0, 40) === snippet).length;
    setSplitting(true);
    try {
      await callAi({ action: "split_meeting", meeting_id: meeting.id, snippet, nth });
      notify("Split into two meetings. Both are being analysed again.", { type: "info" });
      setSplitAt(null);
      refetch();
    } catch (e) {
      notify(`Could not split: ${(e as Error).message}`, { type: "error" });
    } finally {
      setSplitting(false);
    }
  };

  if (!segments.length)
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          title="Transcript not synced yet"
          body="The summary, promises and scorecard were extracted already. The full transcript arrives with the next Wispr sync, or you can import it."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {meeting.share_link && (
                <a href={meeting.share_link} target="_blank" rel="noreferrer">
                  <Btn>Open in Wispr</Btn>
                </a>
              )}
              <Link to="/meetings/import">
                <Btn variant="primary">Import transcript</Btn>
              </Link>
            </div>
          }
        />
        {meeting.wispr_notes_md && (
          <div className="whitespace-pre-wrap rounded-[12px] border border-hairline bg-surface p-4 text-[13px] leading-relaxed text-ink-2">
            {meeting.wispr_notes_md}
          </div>
        )}
      </div>
    );

  const q = query.trim().toLowerCase();
  const visible = segments.map((s, i) => ({ s, i }));
  const matches = q
    ? visible.filter(({ s }) => (english && s.text_en ? s.text_en : s.text).toLowerCase().includes(q)).length
    : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2 bg-page px-1 py-2">
          <label className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-[8px] border border-border bg-surface px-2.5 max-md:h-11">
            <Search className="size-3.5 text-ink-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search in transcript"
              className="flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3 max-md:text-[16px]"
            />
            {q && <span className="num text-[11.5px] text-ink-3">{matches} found</span>}
          </label>
          <div className="flex rounded-[8px] border border-border bg-surface p-0.5" role="group" aria-label="Language">
            {[
              { k: false, l: "Original" },
              { k: true, l: "English" },
            ].map((o) => (
              <button
                key={o.l}
                type="button"
                aria-pressed={english === o.k}
                onClick={() => (o.k && !hasEnglish ? translate() : setEnglish(o.k))}
                className={cn(
                  "h-7 rounded-[6px] px-2.5 text-[12px] font-medium max-md:h-10",
                  english === o.k ? "bg-ink text-page" : "text-ink-2 hover:bg-hover",
                )}
              >
                {o.k && !hasEnglish ? (
                  <span className="inline-flex items-center gap-1">
                    <Languages className="size-3" />
                    {translating ? "Translating" : "Translate to English"}
                  </span>
                ) : (
                  o.l
                )}
              </button>
            ))}
          </div>
        </div>
        <ol className="flex flex-col">
          {visible.map(({ s, i }) => {
            const text = english && s.text_en ? s.text_en : s.text;
            const hit = q && text.toLowerCase().includes(q);
            const prev = segments[i - 1];
            const sameSpeaker = prev && prev.speaker === s.speaker;
            return (
              <li
                key={i}
                ref={(el) => {
                  rowRefs.current[i] = el;
                }}
                className={cn(
                  "group grid grid-cols-[44px_minmax(0,1fr)] gap-3 rounded-[10px] px-2 py-1.5 transition-colors duration-300",
                  flash === i && "bg-hover ring-1 ring-accent-ink/40",
                  q && !hit && "opacity-40",
                )}
              >
                <span className="num pt-0.5 text-[11.5px] text-ink-3">{formatSeconds(s.start_sec)}</span>
                <div className="flex flex-col gap-0.5">
                  {!sameSpeaker && (
                    <span className="flex items-center gap-1.5 pt-2 text-[12px] font-semibold text-ink-2">
                      <Avatarish name={nameFor(s.speaker)} size={18} />
                      {nameFor(s.speaker)}
                    </span>
                  )}
                  <p className="text-[13.5px] leading-relaxed text-ink">
                    <HighlightedText text={text} items={items} query={q} />
                  </p>
                  {canSplit && i > 0 && (
                    <div className="flex items-center gap-2 pt-0.5">
                      {splitAt === i ? (
                        <>
                          <span className="text-[12px] text-ink-2">Two calls start here? Everything above stays in this meeting.</span>
                          <Btn variant="primary" disabled={splitting} onClick={() => splitHere(i)}>
                            {splitting ? "Splitting" : "Split"}
                          </Btn>
                          <Btn disabled={splitting} onClick={() => setSplitAt(null)}>
                            Cancel
                          </Btn>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSplitAt(i)}
                          className="inline-flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] text-ink-3 opacity-0 hover:bg-hover hover:text-ink-2 focus:opacity-100 group-hover:opacity-100 max-md:h-11 max-md:opacity-100"
                        >
                          <Scissors className="size-3" />
                          Split meeting here
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <aside className="flex flex-col gap-4">
        <SpeakerLabels speakers={speakers} participants={data.participants} />
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <div className="eyebrow mb-2">Highlights</div>
          <ul className="flex flex-col gap-1.5 text-[12.5px] text-ink-2">
            {(Object.keys(HL_LABEL) as HlKind[]).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className={cn("underline decoration-2 underline-offset-4", HL_CLASS[k])}>
                  {HL_LABEL[k]}
                </span>
                <span className="num text-[11px] text-ink-3">{items.filter((x) => x.kind === k).length}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
};

const HighlightedText = ({
  text,
  items,
  query,
}: {
  text: string;
  items: HlItem[];
  query: string;
}) => {
  const ranges: { start: number; end: number; item?: HlItem; search?: boolean }[] = [];
  items.forEach((item) => {
    const r = findQuote(text, item.quote);
    if (r && !ranges.some((x) => x.item && r[0] < x.end && r[1] > x.start))
      ranges.push({ start: r[0], end: r[1], item });
  });
  if (query) {
    const lower = text.toLowerCase();
    let at = lower.indexOf(query);
    while (at >= 0 && query) {
      ranges.push({ start: at, end: at + query.length, search: true });
      at = lower.indexOf(query, at + query.length);
    }
  }
  if (!ranges.length) return <>{text}</>;
  const cuts = [...new Set([0, text.length, ...ranges.flatMap((r) => [r.start, r.end])])].sort(
    (a, b) => a - b,
  );
  const out: ReactNode[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    const piece = text.slice(a, b);
    const hl = ranges.find((r) => r.item && r.start <= a && r.end >= b)?.item;
    const sr = ranges.some((r) => r.search && r.start <= a && r.end >= b);
    let node: ReactNode = sr ? <mark className="rounded-[2px] bg-warn-soft text-ink">{piece}</mark> : piece;
    if (hl)
      node = (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                className={cn(
                  "cursor-help underline decoration-2 underline-offset-4",
                  HL_CLASS[hl.kind],
                )}
              />
            }
          >
            {node}
          </TooltipTrigger>
          <TooltipContent className="max-w-xs p-2.5 text-left text-[12px]">
            <div className="mb-0.5 font-semibold">{HL_LABEL[hl.kind]}</div>
            {hl.label}
          </TooltipContent>
        </Tooltip>
      );
    out.push(<Fragment key={a}>{node}</Fragment>);
  }
  return <>{out}</>;
};

const SpeakerLabels = ({
  speakers,
  participants,
}: {
  speakers: string[];
  participants: MeetingParticipant[];
}) => {
  const [update] = useUpdate();
  const notify = useNotify();
  const remember = useRemember();
  const [map, setMap] = useState<Record<string, string>>({});
  const people = participants.filter((p) => p.role !== "mentioned");
  const current = (label: string) =>
    map[label] ?? String(people.find((p) => p.speaker_label === label)?.id ?? "");

  const relabel = (label: string, participantId: string) => {
    setMap((m) => ({ ...m, [label]: participantId }));
    const p = people.find((x) => String(x.id) === participantId);
    if (!p) return;
    // free the label from whoever had it before
    people
      .filter((x) => x.speaker_label === label && x.id !== p.id)
      .forEach((x) =>
        update("meeting_participants", { id: x.id, data: { speaker_label: null }, previousData: x }),
      );
    // learn it (T12): this label means this person from now on
    if (p.role === "self") remember("self_alias", label, { sales_id: p.sales_id ?? null });
    else remember("speaker_alias", label, { contact_id: p.contact_id ?? null, name: p.display_name });
    update(
      "meeting_participants",
      { id: p.id, data: { speaker_label: label, label_confirmed: true }, previousData: p },
      { onSuccess: () => notify(`${label} is now ${p.display_name}`, { type: "info" }) },
    );
  };

  return (
    <div className="rounded-[14px] border border-hairline bg-surface p-4">
      <div className="eyebrow mb-1 flex items-center gap-1.5">
        <Tag className="size-3" /> Speakers
      </div>
      <p className="mb-3 text-[11.5px] text-ink-3">Wispr labels are sometimes wrong. Fix them here.</p>
      <ul className="flex flex-col gap-2.5">
        {speakers.map((label) => {
          const confirmed = people.find((p) => p.speaker_label === label)?.label_confirmed;
          return (
            <li key={label} className="flex flex-col gap-1">
              <span className="flex items-center justify-between text-[12px] text-ink-2">
                <span className="truncate">{label} is</span>
                {confirmed && <span className="text-[10.5px] text-good">Confirmed</span>}
              </span>
              <NativeSelect
                value={current(label)}
                onChange={(e) => relabel(label, e.target.value)}
                aria-label={`Who is ${label}`}
              >
                <option value="">Not matched</option>
                {people.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.role === "self" ? `You (${p.display_name})` : p.display_name}
                  </option>
                ))}
              </NativeSelect>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
