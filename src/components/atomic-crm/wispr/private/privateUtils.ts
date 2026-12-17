// Pure helpers for the Private area (T22): shape of the analysis and the transcript downloads.
export type PrivateAnalysisContent = {
  summary: string;
  themes: { title: string; detail: string }[];
  said_by: { speaker: string; points: string[] }[];
  insights: string[];
  work_on: string[];
  follow_ups: { text: string; when: string | null }[];
};

export type PrivateListItem = {
  id: number;
  title: string;
  started_at: string | null;
  duration_min: number | null;
  private_reason: string | null;
  analysis_status: "none" | "pending" | "ready" | "failed";
  summary: string | null;
};

export type PrivateSession = {
  id: number;
  title: string;
  started_at: string | null;
  duration_min: number | null;
  transcript_text: string | null;
  participants: string[];
  analysis: { status: "pending" | "ready" | "failed"; content: PrivateAnalysisContent | null; error: string | null; analysed_at: string } | null;
};

const dateOf = (iso: string | null) => (iso ? iso.slice(0, 10) : "undated");

/** The full transcript as saved, as plain text or markdown, with a small header. */
export function transcriptFile(s: Pick<PrivateSession, "title" | "started_at" | "duration_min" | "transcript_text" | "participants">, format: "txt" | "md") {
  const text = (s.transcript_text ?? "").replace(/\r\n/g, "\n");
  const meta = [dateOf(s.started_at), s.duration_min ? `${s.duration_min} min` : null, s.participants.length ? `With ${s.participants.join(", ")}` : null].filter(Boolean).join(" | ");
  const body = format === "md" ? text.split("\n").map((l) => (l.trim() ? `${l}\n` : "")).join("\n") : text;
  const content = format === "md" ? `# ${s.title}\n\n${meta}\n\n${body}\n` : `${s.title}\n${meta}\n\n${body}\n`;
  const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "session";
  return { name: `${dateOf(s.started_at)}-${slug}.${format}`, content, mime: format === "md" ? "text/markdown" : "text/plain" };
}

/** The analysis as markdown, for copying out. */
export function analysisMarkdown(title: string, a: PrivateAnalysisContent): string {
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
  return [
    `# ${title}`,
    `## Summary\n${a.summary}`,
    `## Themes\n${a.themes.map((t) => `### ${t.title}\n${t.detail}`).join("\n\n")}`,
    `## What was said, by whom\n${a.said_by.map((p) => `### ${p.speaker}\n${list(p.points)}`).join("\n\n")}`,
    `## Insights\n${list(a.insights)}`,
    `## Things to work on\n${list(a.work_on)}`,
    `## Follow-ups for me\n${list(a.follow_ups.map((f) => `${f.text}${f.when ? ` (${f.when})` : ""}`))}`,
  ].join("\n\n");
}
