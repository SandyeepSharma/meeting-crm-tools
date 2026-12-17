// Talk stats computed in code from segments, never by the model (PRD 10.3 step 6).
import type { Segment, TalkRow } from "./types.ts";

const QUESTION_STARTS = [
  // English
  "what", "why", "how", "when", "where", "who", "whom", "which", "whose",
  "can you", "could you", "would you", "will you", "do you", "did you", "does", "are you", "is it",
  "is there", "have you", "should we", "shall we",
  // Hinglish (Latin script)
  "kya", "kaise", "kyun", "kyu", "kab", "kahan", "kaha", "kaun", "kitna", "kitne", "kitni", "konsa", "kaunsa",
  // Hindi (Devanagari)
  "क्या", "कैसे", "क्यों", "कब", "कहाँ", "कहां", "कौन", "कितना", "कितने",
];

const FILLERS = /\b(um+|uh+|erm|you know|basically|actually|like|matlab|i mean|sort of|kind of)\b/gi;

/** Count questions in a text: sentences ending in "?" plus sentences opening with a question word. */
export function countQuestions(text: string): number {
  const sentences = (text ?? "")
    .split(/(?<=[.?!।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let n = 0;
  for (const s of sentences) {
    if (s.endsWith("?")) {
      n++;
      continue;
    }
    const lower = s.toLowerCase().replace(/^(so|and|but|okay|ok|achha|accha|toh|to|haan|yeah)[,\s]+/, "");
    if (QUESTION_STARTS.some((q) => lower === q || lower.startsWith(q + " "))) n++;
  }
  return n;
}

const wordCount = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/**
 * Per speaker: share of talk time, questions, longest monologue and filler words per minute.
 * Uses segment durations when timestamps look real, else word counts (about 2.5 words a second).
 */
export function computeTalkStats(
  segments: Segment[],
  isSelf: (label: string) => boolean,
  /** Labels that are the same person (for example two labels that are both you) share one row under this key. */
  canonical: (label: string) => string = (l) => l,
): TalkRow[] {
  segments = segments.map((s) => ({ ...s, speaker: canonical(s.speaker) }));
  const by = new Map<string, TalkRow>();
  const timed = segments.some((s) => s.end_sec > s.start_sec);
  for (const s of segments) {
    const words = wordCount(s.text);
    const dur = timed ? Math.max(0, s.end_sec - s.start_sec) : words / 2.5;
    let row = by.get(s.speaker);
    if (!row) {
      row = {
        speaker: s.speaker,
        is_self: isSelf(s.speaker),
        pct: 0,
        seconds: 0,
        words: 0,
        questions: 0,
        longest_monologue_sec: 0,
        filler_per_min: 0,
      };
      by.set(s.speaker, row);
    }
    row.seconds += dur;
    row.words += words;
    row.questions += countQuestions(s.text);
    row.filler_per_min += (s.text.match(FILLERS) ?? []).length; // raw count for now
  }
  // longest monologue: consecutive segments by the same speaker
  let runSpeaker: string | null = null;
  let runStart = 0;
  let runSec = 0;
  const close = () => {
    if (runSpeaker == null) return;
    const row = by.get(runSpeaker)!;
    row.longest_monologue_sec = Math.max(row.longest_monologue_sec, Math.round(runSec));
  };
  for (const s of segments) {
    const words = wordCount(s.text);
    const dur = timed ? Math.max(0, s.end_sec - s.start_sec) : words / 2.5;
    if (s.speaker === runSpeaker) {
      runSec = timed ? s.end_sec - runStart : runSec + dur;
    } else {
      close();
      runSpeaker = s.speaker;
      runStart = s.start_sec;
      runSec = dur;
    }
  }
  close();

  const total = [...by.values()].reduce((n, r) => n + r.seconds, 0) || 1;
  const rows = [...by.values()].map((r) => ({
    ...r,
    seconds: Math.round(r.seconds),
    pct: Math.round((r.seconds / total) * 100),
    filler_per_min: r.seconds > 0 ? Math.round((r.filler_per_min / (r.seconds / 60)) * 10) / 10 : 0,
  }));
  return rows.sort((a, b) => b.pct - a.pct);
}
