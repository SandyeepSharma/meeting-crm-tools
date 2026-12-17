// Small pure helpers shared by the meeting screens (PRD 7.4, 7.5).
import type {
  Meeting,
  MeetingParticipant,
  MeetingStatus,
  Scorecard,
  TranscriptSegment,
} from "../types";

export const LANGUAGE_LABELS: Record<string, string> = {
  hi: "Hindi",
  en: "English",
  "hi-en": "Hinglish",
  "en-hi": "Hinglish",
};

export const languageLabel = (lang: string | null | undefined) =>
  lang ? (LANGUAGE_LABELS[lang] ?? lang.toUpperCase()) : "";

/** "client-call" to "Client call", unless the settings give a label. */
export const typeLabel = (
  type: string | null | undefined,
  options?: { value: string; label: string }[],
) => {
  if (!type) return "";
  const found = options?.find((o) => o.value === type);
  if (found) return found.label;
  const s = type.replace(/[-_]/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const STATUS_LABELS: Record<MeetingStatus, string> = {
  scheduled: "Upcoming",
  synced: "Synced",
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
  private: "Private",
};

export const effectiveStatus = (m: Pick<Meeting, "status" | "is_private">) =>
  m.is_private ? "private" : m.status;

export type MeetingTab =
  | "prep"
  | "recap"
  | "transcript"
  | "scorecard"
  | "map"
  | "followup"
  | "notes";

export const MEETING_TABS: { key: MeetingTab; label: string }[] = [
  { key: "prep", label: "Prep" },
  { key: "recap", label: "Recap" },
  { key: "transcript", label: "Transcript" },
  { key: "scorecard", label: "Scorecard" },
  { key: "map", label: "Map" },
  { key: "followup", label: "Follow-up" },
  { key: "notes", label: "Notes" },
];

/** Prep when the meeting is scheduled or starts within 2 hours, otherwise Recap (PRD 7.5.1). */
export const defaultTab = (
  m: Pick<Meeting, "status" | "started_at">,
  now = Date.now(),
): MeetingTab => {
  if (m.status === "scheduled") return "prep";
  // in the future (which covers "starts within 2 hours")
  if (m.started_at && new Date(m.started_at).getTime() > now) return "prep";
  return "recap";
};

const TS_LINE =
  /^\s*\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-,]?\s*(?:([^:\n]{1,40}?):\s+)?(.*)$/;
const SPEAKER_LINE = /^\s*([^:\n]{1,40}?)(?:\s*\((\d{1,2}:\d{2}(?::\d{2})?)\))?:\s+(.*)$/;

const parseClock = (s: string) => {
  const parts = s.split(":").map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
};

/**
 * Fallback when a meeting has transcript_text but no segments: one segment per paragraph,
 * reading "Speaker: text", "[12:30] Speaker: text" or "Speaker (12:30): text" when present.
 */
export const segmentsFromText = (
  text: string | null | undefined,
): TranscriptSegment[] => {
  if (!text?.trim()) return [];
  const paras = text
    .split(/\n\s*\n|\n(?=\s*\[?\d{1,2}:\d{2})|\n(?=[^:\n]{1,40}:\s)/)
    .map((p) => p.trim())
    .filter(Boolean);
  let lastT = 0;
  return paras.map((p) => {
    let speaker = "";
    let body = p;
    let t: number | null = null;
    const ts = p.match(TS_LINE);
    if (ts && /^\s*\[?\d/.test(p)) {
      t = parseClock(ts[1]);
      speaker = ts[2]?.trim() ?? "";
      body = ts[3];
    } else {
      const sp = p.match(SPEAKER_LINE);
      if (sp && !/\s{2,}/.test(sp[1]) && sp[1].split(" ").length <= 4) {
        speaker = sp[1].trim();
        if (sp[2]) t = parseClock(sp[2]);
        body = sp[3];
      }
    }
    if (t != null) lastT = t;
    return {
      speaker: speaker || "Speaker",
      start_sec: t ?? lastT,
      end_sec: t ?? lastT,
      text: body,
    };
  });
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Character range of a quote inside a text, tolerant to punctuation and case. */
export const findQuote = (
  text: string,
  quote: string | null | undefined,
): [number, number] | null => {
  if (!quote) return null;
  const q = quote.trim();
  if (q.length < 6) return null;
  const direct = text.toLowerCase().indexOf(q.toLowerCase());
  if (direct >= 0) return [direct, direct + q.length];
  // try the first eight words of the quote
  const nq = norm(q).split(" ").slice(0, 8).join(" ");
  if (nq.length < 6) return null;
  const nt = norm(text);
  const at = nt.indexOf(nq);
  if (at < 0) return null;
  // map back roughly: find first word in original text
  const firstWord = nq.split(" ")[0];
  const idx = text.toLowerCase().indexOf(firstWord);
  if (idx < 0) return null;
  return [idx, Math.min(text.length, idx + q.length)];
};

type TalkRow = NonNullable<Scorecard["talk"]>[number];

/**
 * Scorecard talk rows use Wispr's raw speaker labels. Resolve each to a person from
 * meeting_participants (id, then label or name), merge rows of the same person: sum pct and
 * questions, keep the longest monologue, weight fillers by talk share. Names come from the
 * participants ("You" for the self row).
 */
export const resolveTalk = (
  talk: TalkRow[] | null | undefined,
  participants: MeetingParticipant[],
): (TalkRow & { name: string })[] => {
  const people = participants.filter((p) => p.role !== "mentioned");
  const lc = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const groups = new Map<string, (TalkRow & { name: string })[]>();
  const find = (t: TalkRow) =>
    people.find((x) => t.contact_id != null && x.contact_id === t.contact_id) ??
    people.find((x) => t.sales_id != null && x.sales_id === t.sales_id) ??
    people.find((x) => lc(x.speaker_label) === lc(t.speaker) || lc(x.display_name) === lc(t.speaker));
  const generic = (t: TalkRow) => /^speaker \d+$/i.test((t.speaker ?? "").trim());
  const rowsIn = talk ?? [];
  const unresolved = rowsIn.filter((t) => !find(t) && !t.is_self && generic(t));
  const used = new Set(rowsIn.map((t) => find(t)?.id).filter((id) => id != null));
  const spare = people.filter((x) => !used.has(x.id) && x.role !== "self");
  // One unidentified voice and one attendee nobody matched: they are the same person.
  const lone = unresolved.length === 1 && spare.length === 1 ? spare[0] : null;
  // Raw "Speaker N" labels that match nobody collapse into one row, when some rows did resolve.
  const anyResolved = rowsIn.some((t) => find(t) || t.is_self);
  rowsIn.forEach((t) => {
    const other = !lone && anyResolved && unresolved.includes(t);
    const p = find(t) ?? (lone && unresolved[0] === t ? lone : undefined);
    const isSelf = !!t.is_self || p?.role === "self";
    const name = isSelf ? "You" : other ? "Other voices" : (p?.display_name ?? t.speaker);
    const key = isSelf ? "self" : p ? `p${p.id}` : lc(name);
    groups.set(key, [...(groups.get(key) ?? []), { ...t, is_self: isSelf, name }]);
  });
  return [...groups.values()].map((rows) => {
    if (rows.length === 1) return rows[0];
    const pct = rows.reduce((n, r) => n + r.pct, 0);
    const weighted = rows.filter((r) => r.filler_per_min != null);
    const w = weighted.reduce((n, r) => n + r.pct, 0);
    return {
      ...rows[0],
      pct: Math.round(pct * 10) / 10,
      questions: rows.some((r) => r.questions != null)
        ? rows.reduce((n, r) => n + (r.questions ?? 0), 0)
        : null,
      longest_monologue_sec: rows.some((r) => r.longest_monologue_sec != null)
        ? Math.max(...rows.map((r) => r.longest_monologue_sec ?? 0))
        : null,
      filler_per_min: w
        ? Math.round((weighted.reduce((n, r) => n + r.filler_per_min! * r.pct, 0) / w) * 10) / 10
        : null,
    };
  });
};
