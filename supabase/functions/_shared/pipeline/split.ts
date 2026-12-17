// Two calls in one Wispr recording (T18): find the boundary, then split into two meetings.
// The second meeting gets external_id '<wispr id>#2'. Re-sync of the same Wispr id leaves a split alone
// (see ingest.ts), because the '#2' row marks the parent as split.
import type { Db, Llm } from "./types.ts";
import { must } from "./util.ts";
import { SPLIT_SCHEMA, SPLIT_SYSTEM, splitPrompt } from "../prompts/pipeline.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export type Turn = { index: number; offset: number; speaker: string | null; text: string };
export type CalEvent = { external_id: string; title: string | null; starts_at: string | null; ends_at: string | null };

const MIN_TURNS_EACH_SIDE = 6;
const MIN_SHARE = 0.08;
const L = String.raw`[\p{L}\p{M}]`;
const BYE_RE = new RegExp(
  String.raw`(?<!${L})(bye|bye-bye|goodbye|good night|see you|see ya|talk (?:to you )?(?:soon|later)|take care|all the best|बाय|अलविदा)(?!${L})`,
  "iu",
);
const HELLO_RE = new RegExp(
  String.raw`^[^\p{L}\p{N}]*(hello|hi|hey|hullo|namaste|namaskar|good (?:morning|afternoon|evening)|हेलो|हैलो|हाय|हे|हलो|नमस्ते|नमस्कार)(?!${L})`,
  "iu",
);
const LINE_RE = /^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\]?\s*[-|]?\s*)?\**([^:\n*[\]()]{1,60}?)\**\s*:\s*(.*)$/;

const looksLikeSpeaker = (s: string) => {
  const t = s.trim();
  return !!t && t.split(/\s+/).length <= 6 && !/[.?!,;]/.test(t);
};

/** One turn per speaker line of the raw transcript, with the character offset of the line start. */
export function turnsOf(raw: string): Turn[] {
  const turns: Turn[] = [];
  let offset = 0;
  for (const line of raw.split("\n")) {
    const start = offset;
    offset += line.length + 1;
    const t = line.trim();
    if (!t || /^<<<.*>>>$/.test(t)) continue;
    const m = t.match(LINE_RE);
    if (m && looksLikeSpeaker(m[1])) {
      turns.push({ index: turns.length, offset: start, speaker: m[1].trim(), text: m[2].trim() });
    } else if (turns.length) {
      turns[turns.length - 1].text += ` ${t}`;
    }
  }
  return turns;
}

/** Turn indices where a goodbye is followed straight away by a greeting, far enough from both ends. */
export function boundaryCandidates(turns: Turn[], rawLength: number): number[] {
  const out: number[] = [];
  for (let i = MIN_TURNS_EACH_SIDE; i <= turns.length - MIN_TURNS_EACH_SIDE; i++) {
    const share = turns[i].offset / Math.max(1, rawLength);
    if (share < MIN_SHARE || share > 1 - MIN_SHARE) continue;
    if (!HELLO_RE.test(turns[i].text)) continue;
    // walk back: the nearest of goodbye or greeting decides (a second hello right after the first is not a new boundary)
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
      if (HELLO_RE.test(turns[j].text)) break;
      if (turns[j].text.length <= 160 && BYE_RE.test(turns[j].text)) {
        out.push(i);
        break;
      }
    }
  }
  return out;
}

const overlapMin = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / 60000;

/** Calendar events (calendar_watch) that overlap the recording by 10 minutes or more, in time order. */
export async function overlappingEvents(db: Db, meeting: Row): Promise<CalEvent[]> {
  if (!meeting.started_at || !meeting.ended_at) return [];
  const t0 = Date.parse(meeting.started_at);
  const t1 = Date.parse(meeting.ended_at);
  const rows: CalEvent[] =
    must(
      await db
        .from("calendar_watch")
        .select("external_id, title, starts_at, ends_at")
        .lt("starts_at", meeting.ended_at)
        .gt("ends_at", meeting.started_at)
        .order("starts_at"),
      "load calendar",
    ) ?? [];
  return rows.filter((e) => e.starts_at && e.ends_at && overlapMin(t0, t1, Date.parse(e.starts_at), Date.parse(e.ends_at)) >= 10);
}

export type SplitPlan = { turn: number; offset: number; second_title: string | null; reason: string; events: CalEvent[] };

const clip = (s: string, n = 180) => (s.length > n ? `${s.slice(0, n)}...` : s);

/**
 * Cheap checks first (goodbye then greeting, or two calendar events). Only when one of them hits does Haiku
 * look at short excerpts and decide. Returns null for a normal single call.
 */
export async function detectSplit(
  ctx: { db: Db; llm: Llm; log?: (m: string) => void },
  meeting: Row,
): Promise<SplitPlan | null> {
  const raw: string = meeting.transcript_text ?? "";
  const turns = turnsOf(raw);
  if (turns.length < MIN_TURNS_EACH_SIDE * 2) return null;
  const events = await overlappingEvents(ctx.db, meeting);
  const candidates = boundaryCandidates(turns, raw.length);
  const twoEvents = events.length >= 2;
  if (!candidates.length && !twoEvents) return null;

  // where the second calendar event starts, as a position in the transcript (time is proportional to characters)
  let estOffset: number | null = null;
  if (twoEvents && events[1].starts_at && meeting.started_at && meeting.ended_at) {
    const t0 = Date.parse(meeting.started_at);
    const t1 = Date.parse(meeting.ended_at);
    const frac = (Date.parse(events[1].starts_at) - t0) / Math.max(1, t1 - t0);
    if (frac > 0 && frac < 1) estOffset = frac * raw.length;
  }
  const near = (i: number) => (estOffset == null ? i : Math.abs(turns[i].offset - estOffset!));
  let centers = [...candidates].sort((a, b) => near(a) - near(b)).slice(0, 4);
  if (!centers.length && estOffset != null) {
    let best = MIN_TURNS_EACH_SIDE;
    for (let i = MIN_TURNS_EACH_SIDE; i <= turns.length - MIN_TURNS_EACH_SIDE; i++) if (near(i) < near(best)) best = i;
    centers = [best];
  }
  const shown = new Set<number>();
  const windows = centers
    .sort((a, b) => a - b)
    .map((c) => {
      const w = turns.slice(Math.max(0, c - 5), Math.min(turns.length, c + 6));
      w.forEach((t) => shown.add(t.index));
      return w.map((t) => ({ turn: t.index, speaker: t.speaker, text: clip(t.text) }));
    });

  const participants: string[] = (
    must(await ctx.db.from("meeting_participants").select("display_name").eq("meeting_id", meeting.id), "load participants") ?? []
  ).map((p: Row) => p.display_name);
  const res = (await ctx.llm({
    model: "haiku",
    label: "split",
    system: SPLIT_SYSTEM,
    prompt: splitPrompt({ title: meeting.title, participants, events, excerpts: windows }),
    schema: SPLIT_SCHEMA,
    maxTokens: 600,
  })) as { two_calls: boolean; second_call_starts_at: number | null; second_title: string | null; reason: string };
  const at = res.second_call_starts_at;
  if (!res.two_calls || at == null || !shown.has(at) || at < MIN_TURNS_EACH_SIDE || at > turns.length - MIN_TURNS_EACH_SIDE) {
    ctx.log?.(`[${meeting.id}] one call (${res.reason})`);
    return null;
  }
  return { turn: at, offset: turns[at].offset, second_title: res.second_title, reason: res.reason, events };
}

/** Offset of the line that holds `snippet`, the nth time it appears (0 based). For the manual split button. */
export function lineOffsetFor(raw: string, snippet: string, nth = 0): number | null {
  const squash = (x: string) => x.replace(/\s+/g, " ");
  const needle = squash(snippet.trim());
  if (!needle) return null;
  let seen = 0;
  let offset = 0;
  for (const line of raw.split("\n")) {
    if (squash(line).includes(needle) && seen++ === nth) return offset;
    offset += line.length + 1;
  }
  return null;
}

export type ApplyOptions = {
  offset: number;
  secondTitle?: string | null;
  events?: CalEvent[];
  /** Tables of rows derived from a meeting (run.ts DERIVED_TABLES); the first meeting's are cleared. */
  derived: { table: string; column: string }[];
};

const speakersIn = (text: string) => new Set(turnsOf(text).map((t) => t.speaker!.toLowerCase()));

/**
 * Split one meeting at a transcript offset. Returns the id of the new second meeting.
 * Times: the second call starts at the second calendar event when known, else proportionally to the
 * transcript position. The first meeting is reset so the pipeline analyses it again.
 */
export async function applySplit(db: Db, meetingId: number, opts: ApplyOptions): Promise<{ second_id: number }> {
  const m: Row = must(await db.from("meetings").select("*").eq("id", meetingId).single(), "load meeting");
  if (String(m.external_id ?? "").includes("#")) throw new Error("This meeting is already part of a split.");
  const raw: string = m.transcript_text ?? "";
  const childExt = `${m.external_id}#2`;
  const dup = must(await db.from("meetings").select("id").eq("external_id", childExt).maybeSingle(), "find second part");
  if (dup) throw new Error(`Already split: meeting ${dup.id} holds the second part.`);

  const a = raw.slice(0, opts.offset).trimEnd();
  const b = raw.slice(opts.offset).trim();
  if (!a || !b) throw new Error("Pick a line inside the transcript to split at.");
  const t0 = m.started_at ? Date.parse(m.started_at) : NaN;
  const t1 = m.ended_at ? Date.parse(m.ended_at) : NaN;
  const [e1, e2] = opts.events && opts.events.length >= 2 ? [opts.events[0], opts.events[1]] : [null, null];
  let secondStart: number | null = null;
  if (Number.isFinite(t0) && Number.isFinite(t1)) {
    secondStart = e2?.starts_at ? Date.parse(e2.starts_at) : t0 + (opts.offset / Math.max(1, raw.length)) * (t1 - t0);
    secondStart = Math.min(Math.max(secondStart, t0), t1);
  }
  let firstEnd = secondStart;
  if (secondStart != null && e1?.ends_at) firstEnd = Math.min(Date.parse(e1.ends_at), secondStart);
  const iso = (n: number | null) => (n == null ? null : new Date(n).toISOString());
  const mins = (x: number | null, y: number | null) => (x != null && y != null && Number.isFinite(t0) ? Math.max(1, Math.round((y - x) / 60000)) : null);

  const second: Row = must(
    await db
      .from("meetings")
      .insert({
        source: m.source,
        external_id: childExt,
        title: opts.secondTitle?.trim() || e2?.title || `${m.title} (part 2)`,
        started_at: iso(secondStart),
        ended_at: m.ended_at,
        duration_min: mins(secondStart, t1),
        owner_sales_id: m.owner_sales_id,
        share_link: m.share_link,
        folder_ids: m.folder_ids ?? [],
        calendar_event_id: e2?.external_id ?? null,
        transcript_text: b,
        is_private: m.is_private,
        private_reason: m.private_reason,
        status: m.is_private ? "private" : "synced",
      })
      .select("id")
      .single(),
    "insert second part",
  );

  // people: who spoke only in part two moves, who spoke in both (you) is copied, quiet ones follow their name
  const parts: Row[] = must(await db.from("meeting_participants").select("*").eq("meeting_id", meetingId), "load participants") ?? [];
  const inA = speakersIn(a);
  const inB = speakersIn(b);
  const mentions = (text: string, name: string) => {
    const first = name.toLowerCase().split(/\s+/)[0];
    return first.length > 2 && text.toLowerCase().includes(first);
  };
  for (const p of parts) {
    const label = String(p.speaker_label ?? p.display_name ?? "").toLowerCase();
    const onA = inA.has(label);
    const onB = inB.has(label);
    let side: "a" | "b" | "both" = "a";
    if (p.role === "self" || (onA && onB)) side = "both";
    else if (onB && !onA) side = "b";
    else if (!onA && !onB && mentions(b, p.display_name) && !mentions(a, p.display_name)) side = "b";
    if (side === "a") continue;
    if (side === "b") {
      must(await db.from("meeting_participants").update({ meeting_id: second.id }).eq("id", p.id), "move participant");
    } else {
      const { id: _id, meeting_id: _mid, ...rest } = p;
      must(await db.from("meeting_participants").insert({ ...rest, meeting_id: second.id, talk_pct: null }), "copy participant");
    }
  }

  if (!m.is_private) {
    for (const { table, column } of opts.derived) must(await db.from(table).delete().eq(column, meetingId), `clear ${table}`);
  }
  must(
    await db
      .from("meetings")
      .update({
        transcript_text: a,
        transcript_segments: null,
        summary_en: null,
        wispr_summary_md: null, // Wispr's summary covers both calls
        ended_at: iso(firstEnd) ?? m.ended_at,
        duration_min: mins(t0, firstEnd) ?? m.duration_min,
        status: m.is_private ? "private" : "synced",
        pipeline_version: null,
        pipeline_step: null,
        processing_error: null,
      })
      .eq("id", meetingId),
    "update first part",
  );
  must(await db.from("meeting_participants").update({ talk_pct: null }).eq("meeting_id", meetingId), "reset talk share");
  return { second_id: second.id };
}
