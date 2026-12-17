// The meeting pipeline (PRD 10.3). One entry point, used by the edge function (Anthropic API)
// and by the local agent helper in Node (Claude Code headless).
import type { Extraction, Llm, PipelineContext, PipelineStepRow, ScorecardOutput, Segment, StepKey } from "./types.ts";
import { detectLanguage, formatClock, hasDevanagari, parseTranscript, segmentsForPrompt } from "./transcript.ts";
import { resolveSpeakers, type SpeakerResolution } from "./speakers.ts";
import { isGenericVoice, planVoices } from "./attendees.ts";
import { computeTalkStats } from "./talkStats.ts";
import { upsertCrm } from "./crm.ts";
import { buildMindmap } from "./mindmap.ts";
import { resolveFirstNames, rosterBlock, type KnownPerson } from "./names.ts";
import { applyAliasesToExtraction, buildAliases, knownFactsBlock, loadMemory, loadPastContext, pastContextBlock, typeRuleFor } from "./memory.ts";
import { draftRecapAndEmail, recapSetup, type RecapDraft } from "./recap.ts";
import { chunkSegments } from "./chunks.ts";
import { feedbackBlock } from "./feedback.ts";
import { applySplit, detectSplit } from "./split.ts";
import { analysePrivate } from "./privateAnalysis.ts";
import { clamp, ownerName, errorMessage, isoDate, localDate, must, noEmDash } from "./util.ts";
import {
  COMBINED_SYSTEM,
  combinedPrompt,
  combinedSchema,
  PRIVACY_SYSTEM,
  privacyPrompt,
  privacySchema,
  SPEAKER_SCHEMA,
  SPEAKER_SYSTEM,
  speakerPrompt,
  TRANSLATE_SCHEMA,
  TRANSLATE_SYSTEM,
} from "../prompts/pipeline.ts";

export const PIPELINE_VERSION = "w5-2026-12-10";

export const STEPS: { key: StepKey; label: string }[] = [
  { key: "privacy", label: "Privacy" },
  { key: "transcript", label: "Transcript" },
  { key: "promises", label: "Promises" },
  { key: "crm", label: "CRM" },
  { key: "recap", label: "Recap" },
  { key: "scorecard", label: "Scorecard" },
  { key: "map", label: "Map" },
  { key: "chunks", label: "Ask index" },
];

/** Tables that hold rows derived from a meeting. Private meetings must have none. */
export const DERIVED_TABLES: { table: string; column: string }[] = [
  { table: "tasks", column: "meeting_id" },
  { table: "meeting_decisions", column: "meeting_id" },
  { table: "upsell_opportunities", column: "meeting_id" },
  { table: "price_mentions", column: "meeting_id" },
  { table: "extracted_events", column: "meeting_id" },
  { table: "crm_change_proposals", column: "meeting_id" },
  { table: "relationships", column: "source_meeting_id" },
  { table: "scorecards", column: "meeting_id" },
  { table: "scorecard_moments", column: "meeting_id" },
  { table: "coaching_comments", column: "meeting_id" },
  { table: "drafts", column: "meeting_id" },
  { table: "recaps", column: "meeting_id" },
  { table: "meeting_chunks", column: "meeting_id" },
  { table: "mindmaps", column: "meeting_id" },
  { table: "dossiers", column: "meeting_id" },
];

/** Fill embeddings that are missing (for example after the embed function was unavailable). */
export async function embedMissing(ctx: PipelineContext, meetingId: number): Promise<number> {
  if (!ctx.embed) return 0;
  const rows: Row[] = must(
    await ctx.db.from("meeting_chunks").select("id, text, text_en").eq("meeting_id", meetingId).is("embedding", null).order("chunk_index"),
    "load chunks",
  ) ?? [];
  let done = 0;
  for (const r of rows) {
    const [v] = await ctx.embed([r.text_en ?? r.text]);
    must(await ctx.db.from("meeting_chunks").update({ embedding: JSON.stringify(v) }).eq("id", r.id), "save embedding");
    done++;
  }
  return done;
}

export type ProcessResult = {
  meeting_id: number;
  status: "ready" | "private" | "failed";
  promises?: number;
  upsell?: number;
  score?: number | null;
  private_reason?: string | null;
  error?: string;
  /** Set when the recording held two calls: the id of the new second meeting (processed right after this one). */
  split_meeting_id?: number;
};

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

/** Make a meeting private: keep only the raw record, remove every derived row (PRD 6.5, 9.6). */
export async function makeMeetingPrivate(db: PipelineContext["db"], meetingId: number, reason: string) {
  for (const { table, column } of DERIVED_TABLES) {
    must(await db.from(table).delete().eq(column, meetingId), `clear ${table}`);
  }
  // keep private sessions out of the people graph and contact timelines
  must(await db.from("meeting_participants").update({ contact_id: null, talk_pct: null }).eq("meeting_id", meetingId), "unlink participants");
  must(
    await db
      .from("meetings")
      .update({
        is_private: true,
        private_reason: reason,
        status: "private",
        meeting_type: "personal",
        summary_en: null,
        transcript_segments: null,
        company_id: null,
        deal_id: null,
        processing_error: null,
        pipeline_version: PIPELINE_VERSION,
      })
      .eq("id", meetingId),
    "mark private",
  );
}

type UsageRow = { label: string; model: string; input: number; output: number };

/** Writes one sync_runs row per pipeline run: first line is the total, then one line per model call. */
async function logRun(db: PipelineContext["db"], meetingId: number, startedAt: string, usage: UsageRow[], error: string | null) {
  const input = usage.reduce((n, u) => n + u.input, 0);
  const output = usage.reduce((n, u) => n + u.output, 0);
  const lines = [
    `tokens in=${input} out=${output}`,
    `meeting ${meetingId}`,
    ...usage.map((u) => `${u.label} ${u.model} in=${u.input} out=${u.output}`),
  ];
  try {
    await db.from("sync_runs").insert({
      source: "pipeline",
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      meetings_seen: 1,
      meetings_new: 0,
      errors: error ? [{ meeting_id: meetingId, error }] : null,
      log: lines.join("\n"),
    });
  } catch {
    // logging must never fail a meeting
  }
}

/**
 * Entry point. A recording that was never analysed first goes through the split gate (T18): if Wispr recorded
 * two back-to-back calls as one meeting, they become two meetings and both are processed.
 */
export async function processMeeting(ctx: PipelineContext, meetingId: number, opts: { deep?: boolean } = {}): Promise<ProcessResult> {
  // a deeper analysis re-reads a meeting that was already analysed: never split, never re-run the privacy gate
  if (opts.deep) return processOneMeeting(ctx, meetingId, true);
  let secondId: number | null = null;
  try {
    secondId = await splitIfTwoCalls(ctx, meetingId);
  } catch (e) {
    ctx.log?.(`[${meetingId}] split check skipped: ${errorMessage(e)}`);
  }
  const first = await processOneMeeting(ctx, meetingId);
  if (secondId == null) return first;
  await processOneMeeting(ctx, secondId);
  return { ...first, split_meeting_id: secondId };
}

async function splitIfTwoCalls(ctx: PipelineContext, meetingId: number): Promise<number | null> {
  const m: Row = must(await ctx.db.from("meetings").select("*").eq("id", meetingId).single(), "load meeting");
  // only a first analysis: a meeting that already went through the pipeline is never split by guesswork
  if (m.is_private || m.pipeline_version || !m.transcript_text?.trim()) return null;
  if (String(m.external_id ?? "").includes("#") || (m.edited_fields ?? []).includes("transcript_segments")) return null;
  const already = must(await ctx.db.from("meetings").select("id").eq("external_id", `${m.external_id}#2`).maybeSingle(), "find second part");
  if (already) return null;
  const plan = await detectSplit(ctx, m);
  if (!plan) return null;
  const { second_id } = await applySplit(ctx.db, meetingId, {
    offset: plan.offset,
    secondTitle: plan.second_title ? noEmDash(plan.second_title) : null,
    events: plan.events,
    derived: DERIVED_TABLES,
  });
  ctx.log?.(`[${meetingId}] two calls in one recording, split at turn ${plan.turn}: second part is meeting ${second_id} (${plan.reason})`);
  return second_id;
}

async function processOneMeeting(ctx: PipelineContext, meetingId: number, deep = false): Promise<ProcessResult> {
  const { db } = ctx;
  const startedAt = new Date().toISOString();
  const usage: UsageRow[] = [];
  const llm: Llm = (req) =>
    ctx.llm({
      ...req,
      onUsage: (u) => {
        usage.push({ label: req.label ?? "call", model: req.model, input: u.input, output: u.output });
        req.onUsage?.(u);
      },
    });
  const log = ctx.log ?? (() => {});
  const meeting: Row = must(await db.from("meetings").select("*").eq("id", meetingId).single(), "load meeting");
  // Fields a person edited (T10): the pipeline never overwrites them.
  const edited = new Set<string>(meeting.edited_fields ?? []);

  const steps: PipelineStepRow[] = STEPS.map((s) => ({ key: s.key, label: s.label, status: "pending" }));
  let currentKey: StepKey | null = null;
  const save = async (extra: Row = {}) => {
    must(
      await db.from("meetings").update({ pipeline_steps: steps, pipeline_step: currentKey, ...extra }).eq("id", meetingId),
      "save progress",
    );
  };
  const step = async <T>(key: StepKey, fn: () => Promise<T>): Promise<T> => {
    const s = steps.find((x) => x.key === key)!;
    currentKey = key;
    s.status = "running";
    s.started_at = new Date().toISOString();
    await save();
    const t0 = Date.now();
    log(`[${meetingId}] ${key} ...`);
    const out = await fn();
    s.status = "done";
    s.finished_at = new Date().toISOString();
    s.ms = Date.now() - t0;
    log(`[${meetingId}] ${key} done in ${s.ms}ms`);
    await save();
    return out;
  };

  await save({ status: "processing", processing_error: null });

  try {
    // context
    const config: Row = (must(await db.from("configuration").select("config").limit(1), "load config")?.[0]?.config) ?? {};
    const wispr: Row = config.wispr ?? {};
    let ownerId: number | null = meeting.owner_sales_id;
    const team: Row[] = must(await db.from("sales").select("id, first_name, last_name, wispr_account_name, timezone, booking_url, email, administrator"), "load sales") ?? [];
    if (!ownerId) ownerId = (team.find((s) => s.wispr_account_name) ?? team.find((s) => s.administrator) ?? team[0])?.id ?? null;
    const owner = team.find((s) => s.id === ownerId);
    if (!owner) throw new Error("No CRM user to own this meeting");
    if (!meeting.owner_sales_id) await db.from("meetings").update({ owner_sales_id: owner.id }).eq("id", meetingId);
    const tz: string = owner.timezone || "Asia/Kolkata";
    const selfNames = [owner.wispr_account_name, owner.first_name, `${owner.first_name ?? ""} ${owner.last_name ?? ""}`.trim()].filter(Boolean);

    // What the user taught before (T12): aliases resolve in code, rules and notes go into the prompt.
    const memory = await loadMemory(db);
    const aliases = buildAliases(memory);

    const transcript: string = ownerName(meeting.transcript_text ?? "");
    if (!transcript.trim()) throw new Error("No transcript yet. Sync the meeting from Wispr first.");
    let participants: Row[] = must(await db.from("meeting_participants").select("*").eq("meeting_id", meetingId), "load participants") ?? [];

    // Invented "Speaker N" rows from earlier runs are not people (T24): drop them so voices are placed again.
    if (!edited.has("participants")) {
      const ghosts = participants.filter((p) => p.role === "speaker_only" && isGenericVoice(p.display_name) && !p.contact_id && !p.label_confirmed);
      if (ghosts.length) {
        must(await db.from("meeting_participants").delete().in("id", ghosts.map((g) => g.id)), "drop invented speakers");
        participants = participants.filter((p) => !ghosts.includes(p));
      }
    }

    // 1. Gate: privacy and meeting type, from the title and Wispr's summary (a short excerpt only when there is no summary)
    const meetingTypes: string[] = (wispr.meetingTypes ?? []).map((m: Row) => m.value);
    const privacy = await step("privacy", async () => {
      if (deep) {
        if (meeting.is_private) throw new Error("Private sessions have their own analysis in the Private area.");
        return { is_private: false, reason: "", meeting_type: meeting.meeting_type ?? "other" };
      }
      if (meeting.is_private) return { is_private: true, reason: meeting.private_reason ?? "Marked private", meeting_type: "personal" };
      const res = await llm({
        model: "haiku",
        label: "gate",
        system: PRIVACY_SYSTEM,
        prompt: privacyPrompt({
          title: meeting.title,
          participants: participants.map((p) => p.display_name),
          keywords: wispr.privacyKeywords ?? [],
          summary: meeting.wispr_summary_md,
          excerpt: transcript.slice(0, 1500),
          meetingTypes,
        }),
        schema: privacySchema(meetingTypes),
        maxTokens: 1000,
      });
      return res as { is_private: boolean; reason: string; meeting_type: string };
    });
    if (privacy.is_private) {
      for (const s of steps) if (s.status === "pending") s.status = "skipped";
      currentKey = null;
      await save();
      await makeMeetingPrivate(db, meetingId, noEmDash(privacy.reason));
      log(`[${meetingId}] private`);
      await analysePrivate(ctx, meetingId);
      await logRun(db, meetingId, startedAt, usage, null);
      return { meeting_id: meetingId, status: "private", private_reason: privacy.reason };
    }

    // 2 + 3. Normalise and resolve speakers
    const { segments, speakers, talk, language } = await step("transcript", async () => {
      const segments: Segment[] = parseTranscript(transcript, meeting.duration_min ? meeting.duration_min * 60 : null);
      const language = detectLanguage(transcript);
      const speakers = resolveSpeakers(
        segments.map((s) => s.speaker),
        participants.map((p) => ({
          id: p.id,
          display_name: p.display_name,
          speaker_label: p.speaker_label,
          contact_id: p.contact_id,
          sales_id: p.sales_id,
          role: p.role,
          label_confirmed: p.label_confirmed,
        })),
        { sales_id: owner.id, names: selfNames },
        aliases,
      );
      // Wispr labels can be wrong (the client may carry the user's account name): let Haiku check them.
      const labels = [...new Set(segments.map((s) => s.speaker))];
      if (labels.length >= 2) {
        const byLabel = new Map<string, string[]>();
        for (const s of segments) {
          const arr = byLabel.get(s.speaker) ?? [];
          if (arr.join(" ").length < 1500) arr.push(s.text);
          byLabel.set(s.speaker, arr);
        }
        const excerpt = [
          transcript.slice(0, 5000),
          "...",
          transcript.slice(-2500),
        ].join("\n");
        try {
          const check = (await llm({
            model: "haiku",
            label: "speakers",
            system: SPEAKER_SYSTEM,
            prompt: speakerPrompt({
              userNames: selfNames,
              wisprAccountName: owner.wispr_account_name,
              labels,
              participants: participants.filter((p) => !isGenericVoice(p.display_name)).map((p) => p.display_name),
              excerpt,
            }),
            schema: SPEAKER_SCHEMA,
            maxTokens: 2000,
          })) as { self_label: string | null; others: { label: string; name: string | null }[]; confident: boolean; reason: string };
          const current = [...speakers.values()].find((r) => r.is_self)?.label ?? null;
          const confirmed = edited.has("participants") || participants.some((p) => p.label_confirmed);
          if (!confirmed && check.confident && check.self_label && labels.includes(check.self_label) && check.self_label !== current) {
            log(`[${meetingId}] speaker labels swapped: ${check.self_label} is you (${check.reason})`);
            // the row Wispr made for that label is really you: drop it so you are not listed twice
            const dup = participants.find((p) => p.role !== "self" && !p.contact_id && (p.speaker_label === check.self_label || p.display_name === check.self_label));
            if (dup) {
              must(await db.from("meeting_participants").delete().eq("id", dup.id), "drop duplicate participant");
              participants = participants.filter((p) => p.id !== dup.id);
            }
            for (const r of speakers.values()) {
              if (r.label === check.self_label) {
                Object.assign(r, { is_self: true, sales_id: owner.id, contact_id: null, participant_id: participants.find((p) => p.role === "self")?.id ?? null, confidence: "medium" });
              } else if (r.is_self) {
                const other = check.others.find((o) => o.label === r.label);
                const named = participants.find((p) => p.role !== "self" && other?.name && p.display_name.toLowerCase().includes(other.name.toLowerCase().split(" ")[0]));
                Object.assign(r, {
                  is_self: false,
                  sales_id: null,
                  name: named?.display_name ?? other?.name ?? `${r.label} (other side)`,
                  participant_id: named?.id ?? null,
                  contact_id: named?.contact_id ?? null,
                  confidence: "low",
                });
              }
            }
          }
          for (const o of check.others ?? []) {
            const r = speakers.get(o.label);
            if (r && !r.is_self && r.participant_id == null && o.name) r.name = o.name;
          }
        } catch (e) {
          log(`[${meetingId}] speaker check skipped: ${errorMessage(e)}`);
        }
      }
      // Real attendees (T24): more voices than people means Wispr split someone. Merge the extra generic voices into
      // the real attendee (or leave them out), never into new "Speaker N" participants.
      const relabel = new Map<string, string>();
      const merged = new Set<string>();
      {
        const pct0 = new Map(computeTalkStats(segments, (l) => speakers.get(l)?.is_self ?? false).map((t) => [t.speaker, t.pct]));
        const voicePlan = planVoices(
          [...speakers.values()],
          pct0,
          participants.map((p) => ({ id: p.id, display_name: p.display_name, speaker_label: p.speaker_label, contact_id: p.contact_id, sales_id: p.sales_id, role: p.role, label_confirmed: p.label_confirmed })),
          owner.id,
        );
        for (const [label, pid] of voicePlan.merges) {
          const r = speakers.get(label);
          const p = participants.find((x) => x.id === pid);
          if (!r || !p) continue;
          merged.add(label);
          Object.assign(r, { name: p.display_name, participant_id: p.id, contact_id: p.contact_id, sales_id: p.sales_id, confidence: "medium" });
          if (!edited.has("participants") && !edited.has("transcript_segments")) relabel.set(label, p.speaker_label ?? p.display_name);
          log(`[${meetingId}] voice ${label} merged into ${p.display_name} (${voicePlan.voices} voices, ${voicePlan.expected} people)`);
        }
        if (voicePlan.unmapped.length) log(`[${meetingId}] ${voicePlan.unmapped.join(", ")} could not be tied to a person, no participant created`);
      }
      // One source for talk share (header and scorecard): computed here from the segments, with every label
      // that is you counted as the single self row.
      const selfLabel = [...speakers.values()].find((r) => r.is_self)?.label;
      const talk = computeTalkStats(
        segments,
        (label) => speakers.get(label)?.is_self ?? false,
        (label) => (speakers.get(label)?.is_self && selfLabel ? selfLabel : label),
      );
      const pctByParticipant = new Map<number, number>(); // two labels can resolve to one person (taught aliases)
      for (const t of talk) {
        const r = speakers.get(t.speaker);
        if (!r) continue;
        if (r.participant_id) {
          const p = participants.find((x) => x.id === r.participant_id);
          const pct = Math.round(((pctByParticipant.get(r.participant_id) ?? 0) + t.pct) * 10) / 10;
          const firstLabel = !pctByParticipant.has(r.participant_id);
          pctByParticipant.set(r.participant_id, pct);
          must(
            await db
              .from("meeting_participants")
              .update({ spoke: true, talk_pct: pct, ...(!firstLabel || merged.has(t.speaker) || p?.label_confirmed || edited.has("participants") ? {} : { speaker_label: t.speaker }) })
              .eq("id", r.participant_id),
            "update participant",
          );
        } else if (edited.has("participants")) {
          // the user edited the people list: never add rows to it
          continue;
        } else if (r.is_self) {
          const res = must(
            await db
              .from("meeting_participants")
              .insert({ meeting_id: meetingId, sales_id: owner.id, display_name: `${owner.first_name} ${owner.last_name ?? ""}`.trim(), speaker_label: t.speaker, role: "self", spoke: true, talk_pct: t.pct })
              .select("id")
              .single(),
            "insert self participant",
          );
          r.participant_id = res.id;
        } else if (isGenericVoice(t.speaker)) {
          // an invented "Speaker N" voice with no person to give it to: no participant row (T24)
          continue;
        } else {
          const res = must(
            await db
              .from("meeting_participants")
              .insert({ meeting_id: meetingId, display_name: t.speaker, speaker_label: t.speaker, role: "speaker_only", spoke: true, talk_pct: t.pct })
              .select("id")
              .single(),
            "insert speaker",
          );
          r.participant_id = res.id;
        }
      }
      must(
        await db.from("meetings").update({ transcript_segments: relabel.size ? segments.map((x) => (relabel.has(x.speaker) ? { ...x, speaker: relabel.get(x.speaker)! } : x)) : segments, ...(edited.has("language") ? {} : { language }) }).eq("id", meetingId),
        "save segments",
      );
      participants = must(await db.from("meeting_participants").select("*").eq("meeting_id", meetingId), "reload participants") ?? [];
      return { segments, speakers, talk, language };
    });

    const nameFor = (label: string) => {
      const r = speakers.get(label);
      if (!r) return label;
      return r.is_self ? `${owner.first_name ?? r.name} (you)` : r.name;
    };
    const promptTranscript = segmentsForPrompt(segments, nameFor);
    const speakerList = [...speakers.values()].map(
      (r: SpeakerResolution) =>
        `${r.label} = ${r.is_self ? `${owner.first_name} ${owner.last_name ?? ""} (you)` : r.name}${r.confidence === "low" ? " (unsure)" : ""}`,
    );
    const dateLocal = localDate(meeting.started_at, tz);

    // 4 + 6 + 7. ONE Sonnet call over the transcript: extraction, scorecard judgement and recap draft.
    // The meeting type comes from the gate, so the rubric is known before the call.
    const rubrics: Row[] = must(await db.from("scorecard_rubrics").select("*").order("id"), "load rubrics") ?? [];
    const meetingType: string = (edited.has("meeting_type") && meeting.meeting_type) || typeRuleFor(memory, meeting.title) || privacy.meeting_type || "other";
    const rubric =
      rubrics.find((r) => (r.meeting_types ?? []).includes(meetingType)) ??
      rubrics.find((r) => !r.meeting_types || r.meeting_types.length === 0) ??
      rubrics[0];
    const criteria: Row[] = rubric?.criteria ?? [
      { key: "discovery", label: "Discovery", description: "Did you learn their goals?", weight: 1 },
    ];
    const selfTalk = talk.find((t) => t.is_self);
    const minutes = Math.max(1, Math.round((segments[segments.length - 1]?.end_sec ?? 60) / 60));
    const talkFacts = [
      ...talk.map(
        (t) =>
          `- ${nameFor(t.speaker)}: ${t.pct}% of talk time, ${t.questions} questions, longest monologue ${formatClock(t.longest_monologue_sec)}`,
      ),
      `- Call length about ${minutes} minutes`,
      selfTalk ? `- Your questions per minute: ${(selfTalk.questions / minutes).toFixed(2)}` : "- Your voice was not identified in the transcript",
    ].join("\n");

    // Who is who by full name (T22): the team on one side, participants and CRM contacts on the other.
    const known: KnownPerson[] = [];
    {
      const contactRows: Row[] = must(await db.from("contacts").select("id, first_name, last_name, company_id").limit(400), "load roster contacts") ?? [];
      const companyRows: Row[] = must(await db.from("companies").select("id, name").limit(400), "load roster companies") ?? [];
      for (const s of team) {
        if (s.id === owner.id) continue;
        const n = `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim();
        if (n) known.push({ name: n, side: "team" });
      }
      for (const p of participants) {
        if (p.role === "self" || p.sales_id != null || !p.display_name) continue;
        const c = contactRows.find((x) => x.id === p.contact_id);
        known.push({ name: p.display_name, side: "other", company: c ? (companyRows.find((x) => x.id === c.company_id)?.name ?? null) : null });
      }
    }

    const combined = await step("promises", async () => {
      const contactsCtx: Row[] = must(await db.from("contacts").select("id, first_name, last_name, company_id, title").limit(400), "load contacts") ?? [];
      const companiesCtx: Row[] = must(await db.from("companies").select("id, name").limit(400), "load companies") ?? [];
      const companyName = (id: number | null) => companiesCtx.find((c) => c.id === id)?.name ?? null;
      const linked = participants
        .filter((p) => p.role !== "self")
        .map((p) => {
          const c = contactsCtx.find((x) => x.id === p.contact_id);
          return `- ${p.display_name}${c?.title ? `, ${c.title}` : ""}${c ? `, ${companyName(c.company_id) ?? "no company"}` : ""}`;
        });
      const contactName = (id: number) => {
        const c = contactsCtx.find((x) => x.id === id);
        return c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() : "contact";
      };
      const seenIds = [
        ...participants.map((p) => p.contact_id),
        ...[...speakers.values()].map((r) => r.contact_id),
      ].filter((id): id is number => typeof id === "number");
      const past = pastContextBlock(await loadPastContext(db, { id: meetingId, started_at: meeting.started_at }, seenIds, contactName));
      const facts = knownFactsBlock(memory);
      const roster = rosterBlock(known);
      const crmContext = [
        roster,
        facts ? `Known facts about this user (they corrected these before, follow them):\n${facts}` : "",
        feedbackBlock(meeting),
        past ? `Context from past calls (earlier meetings only, not part of this transcript):\n${past}` : "",
        `Participants on file:\n${linked.join("\n") || "- none"}`,
        meeting.company_id ? `Company for this meeting: ${companyName(meeting.company_id)}` : "",
        `Known companies: ${companiesCtx.map((c) => c.name).join(", ")}`,
        `Allowed deal stages: ${(config.dealStages ?? []).map((m: Row) => m.value).join(", ")}`,
      ]
        .filter(Boolean)
        .join("\n");
      const res = await llm({
        model: deep ? "opus" : "sonnet",
        label: deep ? "combined-deep" : "combined",
        system: COMBINED_SYSTEM,
        prompt: combinedPrompt({
          title: meeting.title,
          meetingType,
          meetingDateLocal: dateLocal,
          timezone: tz,
          durationMin: meeting.duration_min,
          speakers: speakerList,
          crmContext,
          wisprSummary: meeting.wispr_summary_md,
          rubric: criteria.map((c) => ({ key: c.key, label: c.label, description: c.description, weight: c.weight })),
          talkFacts,
          recapFacts: recapSetup({
            owner,
            clients: participants.filter((p) => p.role !== "self" && p.sales_id == null).map((p) => p.display_name),
            clientLanguage: wispr.clientLanguage || "en",
            hasBookingLink: !!(owner.booking_url || wispr.bookingUrl),
          }),
          transcript: promptTranscript,
          deep,
        }),
        schema: combinedSchema({ dealStages: (config.dealStages ?? []).map((m: Row) => m.value), rubricKeys: criteria.map((c) => c.key) }),
        maxTokens: deep ? 64000 : 48000,
      });
      const { scorecard, recap, ...rest } = noEmDash(res) as Omit<Extraction, "meeting_type"> & { scorecard: ScorecardOutput; recap: RecapDraft };
      const ex: Extraction = { ...rest, meeting_type: meetingType, constraints: rest.constraints ?? [] };
      const renamed = applyAliasesToExtraction(ex, aliases);
      if (renamed) log(`[${meetingId}] ${renamed} names resolved from memory`);
      // bare first names shared by two people: resolve by side and company, flag what is still unclear
      const unclear = resolveFirstNames(ex, known, selfNames);
      const seen = new Set((ex.name_flags ?? []).map((f) => f.said.toLowerCase()));
      ex.name_flags = [...(ex.name_flags ?? []), ...unclear.filter((f) => !seen.has(f.said.toLowerCase()))];
      must(
        await db
          .from("meetings")
          .update({
            ...(edited.has("meeting_type") ? {} : { meeting_type: ex.meeting_type }),
            ...(edited.has("language") ? {} : { language: ex.language || language }),
            summary_en: { one_liner: ex.one_liner, topics: ex.topics },
          })
          .eq("id", meetingId),
        "save summary",
      );
      return { ex, scorecard, recap };
    });
    const extraction: Extraction = combined.ex;

    // 5. CRM
    const crm = await step("crm", () =>
      upsertCrm({
        db,
        meeting: {
          id: meetingId,
          title: meeting.title,
          started_at: meeting.started_at,
          company_id: meeting.company_id,
          deal_id: meeting.deal_id,
          edited_fields: [...edited],
        },
        self: { id: owner.id, names: selfNames },
        team: team.map((s) => ({ id: s.id, first_name: s.first_name, last_name: s.last_name })),
        extraction,
        speakers,
        dealStages: (config.dealStages ?? []).map((m: Row) => m.value),
      }),
    );

    // 7. Recap draft and follow-up email
    await step("recap", () =>
      draftRecapAndEmail(ctx, meetingId, {
        oneLiner: extraction.one_liner,
        topics: extraction.topics,
        constraints: extraction.constraints ?? [],
        mainContactId: crm.main_contact_id,
        draft: combined.recap,
      }),
    );

    // 6. Scorecard: the judgement came with the combined call, the numbers around it are computed here
    const score = await step("scorecard", async () => {
      const res = combined.scorecard;
      const self = selfTalk;

      const dims: Row = {};
      let wsum = 0;
      let total = 0;
      for (const c of criteria) {
        const d = res.dims.find((x) => x.key === c.key);
        if (!d) continue;
        const s = clamp(Math.round(d.score), 0, 10);
        dims[c.key] = { score: s, why: d.why };
        total += s * (c.weight ?? 1);
        wsum += c.weight ?? 1;
      }
      const overall = wsum ? Math.round((total / wsum) * 10) : null;
      const talkJson = talk.map((t) => {
        const r = speakers.get(t.speaker);
        return {
          speaker: nameFor(t.speaker).replace(/ \(you\)$/, ""),
          contact_id: r?.contact_id ?? null,
          sales_id: r?.is_self ? owner.id : r?.sales_id ?? null,
          is_self: t.is_self,
          pct: t.pct,
          questions: t.questions,
          longest_monologue_sec: t.longest_monologue_sec,
          filler_per_min: t.filler_per_min,
        };
      });
      must(
        await db.from("scorecards").upsert(
          {
            meeting_id: meetingId,
            rubric_id: rubric?.id ?? null,
            overall,
            dims,
            talk: talkJson,
            questions_by_owner: self?.questions ?? null,
            longest_monologue_sec: self?.longest_monologue_sec ?? null,
            price_discussed: res.price_discussed,
            next_step_locked: res.next_step_locked,
            next_step_date: isoDate(res.next_step_date),
            hesitations: (res.hesitations ?? []).slice(0, 3),
            coaching: (res.coaching ?? []).slice(0, 3),
            reflection_question: res.reflection_question,
          },
          { onConflict: "meeting_id" },
        ),
        "save scorecard",
      );
      must(await db.from("scorecard_moments").delete().eq("meeting_id", meetingId), "clear moments");
      if (res.moments?.length) {
        must(
          await db.from("scorecard_moments").insert(
            res.moments.slice(0, 14).map((m) => ({
              meeting_id: meetingId,
              t_sec: Math.max(0, Math.round(m.t_sec)),
              sentiment: clamp(Math.round(m.sentiment), -2, 2),
              kind: m.kind,
              note: m.note,
              evidence_quote: m.evidence_quote,
            })),
          ),
          "insert moments",
        );
      }
      return { overall, hesitations: res.hesitations ?? [] };
    });

    // 8. Mind map
    await step("map", async () => {
      const graph = buildMindmap(meeting.title, extraction, score.hesitations.slice(0, 3));
      must(
        await db.from("mindmaps").upsert({ meeting_id: meetingId, graph, updated_at: new Date().toISOString() }, { onConflict: "meeting_id" }),
        "save mindmap",
      );
    });

    // 9. Chunks and embeddings
    await step("chunks", async () => {
      if (deep) {
        // the transcript did not change: keep the existing search index
        const have = must(await db.from("meeting_chunks").select("id").eq("meeting_id", meetingId).or("speaker.is.null,speaker.neq.client_notes").limit(1), "check chunks") ?? [];
        if (have.length) return;
      }
      const chunks = chunkSegments(segments, { nameFor: (l) => nameFor(l).replace(/ \(you\)$/, "") });
      const textEn: (string | null)[] = chunks.map(() => null);
      const needs = chunks.map((c, i) => ({ c, i })).filter(({ c }) => hasDevanagari(c.text));
      const batches: (typeof needs)[] = [];
      for (let b = 0; b < needs.length; b += 25) batches.push(needs.slice(b, b + 25));
      // two batches at a time: the helper runs at most two `claude -p` processes anyway
      for (let b = 0; b < batches.length; b += 2) {
        await Promise.all(
          batches.slice(b, b + 2).map(async (batch) => {
            const res = await llm({
              model: "haiku",
              label: "translate",
              system: TRANSLATE_SYSTEM,
              // clock times and speaker prefixes cost tokens and do not help search
              prompt: batch.map(({ c }, k) => `### ${k + 1}\n${c.text.replace(/^\[[\d:]+\] [^:\n]{1,60}: /gm, "")}`).join("\n\n"),
              schema: TRANSLATE_SCHEMA,
              maxTokens: 32000,
            });
            batch.forEach(({ i }, k) => (textEn[i] = noEmDash(res.translations?.[k] ?? null)));
          }),
        );
      }
      let embeddings: (number[] | null)[] = chunks.map(() => null);
      if (ctx.embed && chunks.length) {
        try {
          embeddings = await ctx.embed(chunks.map((c, i) => textEn[i] ?? c.text));
        } catch (e) {
          log(`[${meetingId}] embeddings failed: ${errorMessage(e)}`);
        }
      }
      // client notes chunks (Share with client) are not transcript chunks: keep them
      must(
        await db.from("meeting_chunks").delete().eq("meeting_id", meetingId).or("speaker.is.null,speaker.neq.client_notes"),
        "clear chunks",
      );
      const rows = chunks.map((c, i) => ({
        meeting_id: meetingId,
        chunk_index: c.chunk_index,
        start_sec: c.start_sec,
        end_sec: c.end_sec,
        speaker: c.speaker,
        text: c.text,
        text_en: textEn[i],
        embedding: embeddings[i] ? JSON.stringify(embeddings[i]) : null,
      }));
      for (let b = 0; b < rows.length; b += 50) {
        must(await db.from("meeting_chunks").insert(rows.slice(b, b + 50)), "insert chunks");
      }
    });

    // 10. Notify and finish
    currentKey = null;
    const nPromises = must(
      await db.from("tasks").select("id", { count: "exact", head: false }).eq("meeting_id", meetingId).neq("status", "dropped"),
      "count tasks",
    )?.length ?? 0;
    const title = meeting.title.replace(/\s*\(.*\)\s*$/, "");
    must(
      await db.from("notifications").insert({
        sales_id: owner.id,
        kind: "meeting_ready",
        title: `${title} ${deep ? "deeper analysis" : "call"} is ready: ${nPromises} promise${nPromises === 1 ? "" : "s"}, ${crm.upsell} upsell, score ${score.overall ?? "n/a"}`,
        body: extraction.one_liner,
        link: `/meetings/${meetingId}/show`,
      }),
      "notify",
    );
    const tokensUsed = usage.reduce((n, u) => n + u.input + u.output, 0);
    await save({
      status: "ready",
      processing_error: null,
      pipeline_version: PIPELINE_VERSION,
      ...(deep ? { deep_analysed_at: new Date().toISOString() } : {}),
      est_tokens: tokensUsed || Math.round((transcript.length / 3.5) * 3),
    });
    await logRun(db, meetingId, startedAt, usage, null);
    try {
      await db.rpc("compute_network_strength");
    } catch {
      // not critical
    }
    return { meeting_id: meetingId, status: "ready", promises: nPromises, upsell: crm.upsell, score: score.overall };
  } catch (e) {
    const msg = errorMessage(e);
    const s = steps.find((x) => x.key === currentKey);
    if (s) {
      s.status = "failed";
      s.finished_at = new Date().toISOString();
    }
    log(`[${meetingId}] failed: ${msg}`);
    await save({ status: "failed", processing_error: msg.slice(0, 2000) });
    await logRun(db, meetingId, startedAt, usage, msg.slice(0, 500));
    return { meeting_id: meetingId, status: "failed", error: msg };
  }
}

export { formatClock };
