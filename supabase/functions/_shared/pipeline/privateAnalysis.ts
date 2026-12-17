// Analysis of a private session (therapy, couple or personal conversation), T22. Only ever runs on the local Claude CLI
// (ctx.privateLlm): the content never goes to an API key, a log or the business pipeline. The result is stored in
// private_analyses, which only the passcode-gated Private area can read.
import type { Llm, PipelineContext } from "./types.ts";
import { ownerName, errorMessage, must, noEmDash } from "./util.ts";
import { arr, nstr, obj, str } from "../prompts/schema.ts";
import { WRITING_RULES } from "../prompts/rules.ts";

export const PRIVATE_SYSTEM = `You help the user reflect on a private, personal conversation he recorded (therapy, a couple session or another personal talk). Read the whole transcript and write for the user himself, in second person where it fits ("you said", "you could try"). Be warm, honest and specific, never clinical and never preachy. This is not a business call: no scorecard, no sales or CRM language, no ratings of him.

What to write:
- summary: 4 to 8 sentences on what the session was about and where it ended.
- themes: the main themes in the order they came up, each with a short title and 2 to 5 sentences of detail.
- said_by: for each speaker, what they said and asked for, in 3 to 8 plain bullets. Use the names or roles that are clear from the conversation (for example "the user", "Therapist", "Partner"). Speaker labels in the transcript can be wrong, so decide who is who from context.
- insights: patterns, turning points and things that seemed to land, each one a sentence or two.
- work_on: concrete things for the user to work on, practices, homework or ideas that came up or follow from it.
- follow_ups: actions the user himself committed to or was asked to do (with when, if a time was said), and things to bring to the next session.
Stay faithful to what was said. Do not diagnose, do not invent facts, and keep the words people used when they matter. Plain language. Transcripts can be in Hindi, Hinglish or English: write in English.

${WRITING_RULES}`;

export const PRIVATE_SCHEMA = obj({
  summary: str(),
  themes: arr(obj({ title: str(), detail: str() })),
  said_by: arr(obj({ speaker: str(), points: arr(str()) })),
  insights: arr(str()),
  work_on: arr(str()),
  follow_ups: arr(obj({ text: str(), when: nstr("When, if a time was said") })),
});

export type PrivateAnalysis = {
  summary: string;
  themes: { title: string; detail: string }[];
  said_by: { speaker: string; points: string[] }[];
  insights: string[];
  work_on: string[];
  follow_ups: { text: string; when: string | null }[];
};

export function privatePrompt(input: { title: string; date: string; participants: string[]; transcript: string }): string {
  return `Session: ${input.title}${input.date ? `, ${input.date}` : ""}
Participants listed: ${input.participants.join(", ") || "unknown"}

Transcript:
"""
${input.transcript}
"""`;
}

/** Analyse one private meeting and store the result. Never throws: a failure is stored as status "failed". */
export async function analysePrivate(ctx: PipelineContext, meetingId: number): Promise<"ready" | "failed" | "skipped"> {
  const llm: Llm | undefined = ctx.privateLlm;
  const log = ctx.log ?? (() => {});
  if (!llm) return "skipped"; // no local model in this runtime: the Private area offers "Analyse" (runs on the Mac)
  const { db } = ctx;
  try {
    const m = must(await db.from("meetings").select("id, title, started_at, transcript_text, is_private").eq("id", meetingId).single(), "load private meeting");
    if (!m.is_private) throw new Error("Not a private meeting");
    if (!m.transcript_text?.trim()) throw new Error("No transcript to analyse");
    const parts = must(await db.from("meeting_participants").select("display_name").eq("meeting_id", meetingId), "load participants") ?? [];
    must(await db.from("private_analyses").upsert({ meeting_id: meetingId, status: "pending", error: null }, { onConflict: "meeting_id" }), "mark pending");
    log(`[${meetingId}] private analysis ...`); // never log the content
    const res = (await llm({
      model: "opus",
      label: "private",
      system: PRIVATE_SYSTEM,
      prompt: privatePrompt({
        title: ownerName(m.title),
        date: m.started_at ? String(m.started_at).slice(0, 10) : "",
        participants: parts.map((p: { display_name: string }) => ownerName(p.display_name)),
        transcript: ownerName(m.transcript_text),
      }),
      schema: PRIVATE_SCHEMA,
      maxTokens: 16000,
    })) as PrivateAnalysis;
    must(
      await db.from("private_analyses").upsert(
        { meeting_id: meetingId, status: "ready", content: noEmDash(res), model: "opus", error: null, analysed_at: new Date().toISOString() },
        { onConflict: "meeting_id" },
      ),
      "save private analysis",
    );
    log(`[${meetingId}] private analysis done`);
    return "ready";
  } catch (e) {
    const msg = errorMessage(e).slice(0, 300);
    log(`[${meetingId}] private analysis failed: ${msg}`);
    try {
      await db.from("private_analyses").upsert({ meeting_id: meetingId, status: "failed", error: msg }, { onConflict: "meeting_id" });
    } catch {
      // nothing more to do
    }
    return "failed";
  }
}
