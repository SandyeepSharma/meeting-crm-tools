// Transcript normalisation (PRD 10.3 step 2): Wispr plaintext transcript -> speaker segments.
import type { Segment } from "./types.ts";

const TS = String.raw`(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)`;

// "[00:01:23] Speaker: text" or "00:01:23 - Speaker: text"
const RE_TS_FIRST = new RegExp(String.raw`^\s*\[?${TS}\]?\s*[-|]?\s*([^:\[\]]{1,80}?)\s*:\s*(.*)$`);
// "Speaker [00:01:23]: text" or "Speaker (00:01:23) text"
const RE_SPEAKER_TS = new RegExp(String.raw`^\s*\**([^:\[\]()*]{1,80}?)\**\s*[\[(]${TS}[\])]\s*:?\s*(.*)$`);
// "Speaker 00:01:23" alone on a line, text on the following lines
const RE_HEADER = new RegExp(String.raw`^\s*\**([^:\[\]()*\d][^:\[\]()*]{0,79}?)\**\s+[\[(]?${TS}[\])]?\s*$`);
// "**Speaker:** text" or "Speaker: text" (no timestamp)
const RE_SPEAKER_ONLY = /^\s*\*{0,2}([^:\n*]{1,60}?)\*{0,2}\s*:\*{0,2}\s+(.*)$/;

export function parseTimestamp(ts: string): number {
  const parts = ts.split(":").map((p) => parseFloat(p));
  if (parts.some((p) => Number.isNaN(p))) return 0;
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  return Math.round(parts[0]);
}

const looksLikeSpeaker = (s: string) => {
  const t = s.trim();
  if (!t || t.length > 60) return false;
  if (/^(https?|www)\b/i.test(t)) return false;
  // a speaker label has few words and no sentence punctuation
  if (t.split(/\s+/).length > 6) return false;
  // allow name abbreviations like "Dr. Meera Kulkarni" or "A. Kumar"
  const noAbbrev = t.replace(/\b(Dr|Mr|Mrs|Ms|Prof|Jr|Sr|St|[A-Z])\./g, "$1");
  return !/[.?!,;]/.test(noAbbrev);
};

type Draft = { speaker: string; start: number | null; text: string };

/**
 * Parse a Wispr transcript into segments. Handles timestamped and untimed formats.
 * When there are no timestamps, start/end are estimated from character position and duration.
 */
export function parseTranscript(raw: string, durationSec?: number | null): Segment[] {
  const text = (raw ?? "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const drafts: Draft[] = [];
  let current: Draft | null = null;

  const push = (d: Draft) => {
    if (current && current.speaker === d.speaker && d.start === null) {
      current.text += (current.text ? " " : "") + d.text;
      return;
    }
    current = d;
    drafts.push(d);
  };

  for (const lineRaw of lines) {
    const line = lineRaw.trim();
    if (!line) continue;
    if (/^\[?(transcript truncated|\.\.\.|continued)/i.test(line)) continue;
    if (/^<<<.*>>>$/.test(line)) continue; // Wispr's wrapper lines around the transcript
    let m = line.match(RE_TS_FIRST);
    if (m && looksLikeSpeaker(m[2])) {
      push({ speaker: clean(m[2]), start: parseTimestamp(m[1]), text: m[3].trim() });
      continue;
    }
    m = line.match(RE_SPEAKER_TS);
    if (m && looksLikeSpeaker(m[1])) {
      push({ speaker: clean(m[1]), start: parseTimestamp(m[2]), text: m[3].trim() });
      continue;
    }
    m = line.match(RE_HEADER);
    if (m && looksLikeSpeaker(m[1])) {
      push({ speaker: clean(m[1]), start: parseTimestamp(m[2]), text: "" });
      continue;
    }
    m = line.match(RE_SPEAKER_ONLY);
    if (m && looksLikeSpeaker(m[1])) {
      push({ speaker: clean(m[1]), start: null, text: m[2].trim() });
      continue;
    }
    // continuation line
    if (current) {
      (current as Draft).text += ((current as Draft).text ? " " : "") + line;
    } else {
      current = { speaker: "Unknown", start: null, text: line };
      drafts.push(current);
    }
  }

  const kept = drafts.filter((d) => d.text.trim().length > 0);
  if (kept.length === 0) return [];

  const hasTimes = kept.filter((d) => d.start !== null).length >= Math.max(1, kept.length * 0.5);
  const totalChars = kept.reduce((n, d) => n + d.text.length, 0) || 1;
  const duration =
    durationSec && durationSec > 0
      ? durationSec
      : Math.round(totalChars / 15); // about 15 characters per second of speech

  const segments: Segment[] = [];
  let charPos = 0;
  for (let i = 0; i < kept.length; i++) {
    const d = kept[i];
    let start: number;
    if (hasTimes && d.start !== null) start = d.start;
    else if (hasTimes) start = segments.length ? segments[segments.length - 1].start_sec : 0;
    else start = Math.round((charPos / totalChars) * duration);
    charPos += d.text.length;
    segments.push({ speaker: d.speaker, start_sec: start, end_sec: start, text: d.text.trim() });
  }
  for (let i = 0; i < segments.length; i++) {
    const next = segments[i + 1];
    if (next) segments[i].end_sec = Math.max(segments[i].start_sec, next.start_sec);
    else {
      const est = segments[i].start_sec + Math.max(2, Math.round(segments[i].text.length / 15));
      segments[i].end_sec = durationSec && durationSec > segments[i].start_sec ? Math.min(durationSec, est) : est;
    }
  }
  return segments;
}

const clean = (s: string) => s.replace(/\*+/g, "").replace(/\s+/g, " ").trim();

const HINGLISH = new Set([
  "hai", "hain", "nahi", "nahin", "kya", "toh", "to", "mein", "main", "aur", "ki", "ka", "ke", "haan",
  "accha", "acha", "achha", "yaar", "bhai", "matlab", "kuch", "bhi", "ho", "hoga", "tha", "thi", "kar",
  "karna", "karte", "raha", "rahe", "wala", "wali", "abhi", "phir", "kaise", "kyun", "bahut", "sab",
  "apna", "apne", "mujhe", "tum", "aap", "hum", "jo", "woh", "ye", "yeh", "na", "ji", "theek", "thik",
]);

/** Detect hi, hi-en (Hinglish) or en from text. */
export function detectLanguage(text: string): "hi" | "hi-en" | "en" {
  const sample = (text ?? "").slice(0, 20000);
  const letters = sample.replace(/[^\p{L}]/gu, "");
  if (!letters.length) return "en";
  const deva = (sample.match(/[ऀ-ॿ]/g) ?? []).length;
  const devaRatio = deva / letters.length;
  const words = sample.toLowerCase().match(/[a-z]+/g) ?? [];
  const hiWords = words.filter((w) => HINGLISH.has(w)).length;
  const hiRatio = words.length ? hiWords / words.length : 0;
  if (devaRatio > 0.5) return "hi";
  if (devaRatio > 0.1 || hiRatio > 0.06) return "hi-en";
  return "en";
}

export const hasDevanagari = (s: string) => /[ऀ-ॿ]/.test(s ?? "");

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Transcript text for prompts: "[mm:ss] Name: text" with resolved speaker names. */
export function segmentsForPrompt(
  segments: Segment[],
  nameFor: (label: string) => string = (l) => l,
  maxChars = 400000,
): string {
  const out: string[] = [];
  let n = 0;
  for (const s of segments) {
    const line = `[${formatClock(s.start_sec)}] ${nameFor(s.speaker)}: ${s.text}`;
    n += line.length + 1;
    if (n > maxChars) break;
    out.push(line);
  }
  return out.join("\n");
}
