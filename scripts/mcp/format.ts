// Pure helpers for the Meeting CRM MCP server (kept separate so they can be unit tested).
type Row = Record<string, any>;

export const TZ = "Asia/Kolkata";
export const TRANSCRIPT_LIMIT = 60_000;

/** YYYY-MM-DD in Asia/Kolkata, optionally shifted by whole days. */
export function todayIso(addDays = 0, now: Date = new Date()): string {
  const d = new Date(now.getTime() + addDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function personName(c: Row): string {
  return [c.first_name, c.last_name].filter((s) => s && String(s).trim()).join(" ").trim() || "(no name)";
}

/** The parts of a meeting row worth sending to a model; transcript only when asked, and capped. */
export function compactMeeting(m: Row, includeTranscript: boolean): Row {
  const s = m.summary_en ?? {};
  const out: Row = {
    id: m.id,
    title: m.title,
    started_at: m.started_at,
    duration_min: m.duration_min,
    meeting_type: m.meeting_type,
    language: m.language,
    one_liner: s.one_liner ?? null,
    topics: s.topics ?? null,
    wispr_summary: m.wispr_summary_md ?? null,
    user_notes: m.user_notes ?? null,
    archived: !!m.archived_at,
  };
  if (includeTranscript) {
    const t = String(m.transcript_text ?? "");
    out.transcript = t.length > TRANSCRIPT_LIMIT ? `${t.slice(0, TRANSCRIPT_LIMIT)}\n[cut at ${TRANSCRIPT_LIMIT} characters of ${t.length}]` : t;
  }
  return out;
}

const STOP = new Set(["the", "a", "an", "my", "with", "about", "call", "calls", "meeting", "meetings", "and", "of", "for", "on", "to", "in"]);

/** Search words for meetings: lowercase, no filler words, no characters that break a PostgREST filter. */
export function queryWords(query: string | undefined): string[] {
  return String(query ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
}
