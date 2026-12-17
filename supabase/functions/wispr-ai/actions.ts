// Implementations of every AiAction in src/components/atomic-crm/wispr/ai/aiClient.ts.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { supabaseAdmin as admin } from "../_shared/supabaseAdmin.ts";
import type { Llm } from "../_shared/pipeline/types.ts";
import { DERIVED_TABLES, processMeeting } from "../_shared/pipeline/run.ts";
import { applySplit, lineOffsetFor, overlappingEvents } from "../_shared/pipeline/split.ts";
import { draftRecapAndEmail } from "../_shared/pipeline/recap.ts";
import { ingestMeeting } from "../_shared/pipeline/ingest.ts";
import { formatClock } from "../_shared/pipeline/transcript.ts";
import { generateToken, must, noEmDash } from "../_shared/pipeline/util.ts";
import {
  ASK_SYSTEM,
  COMMAND_SCHEMA,
  COMMAND_SYSTEM,
  CLIENT_SUMMARY_SCHEMA,
  CLIENT_SUMMARY_SYSTEM,
  CONTACT_SUMMARY_SYSTEM,
  DOSSIER_SCHEMA,
  DOSSIER_SYSTEM,
  EMAIL_SCHEMA,
  FOLLOW_UP_REWRITE_SYSTEM,
  LINES_SCHEMA,
  MEETING_CHAT_SCHEMA,
  MEETING_CHAT_SYSTEM,
  NUDGE_SYSTEM,
  PROPOSAL_SCHEMA,
  PROPOSAL_SYSTEM,
  START_WITH_AI_SCHEMA,
  START_WITH_AI_SYSTEM,
  TRANSCRIPT_TRANSLATE_SYSTEM,
} from "../_shared/prompts/actions.ts";
import { routeAsk } from "./askRouter.ts";
import { verifyAssertion, verifyRegistration } from "../_shared/passkey.ts";
import { edgePipelineContext, embedViaFunction, hasApiKey, helper } from "../_shared/wisprEdge.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export class ActionError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type ActionCtx = {
  db: SupabaseClient; // acts as the user (row level security)
  sale: Row; // the user's sales row
  llm: Llm;
  appUrl: string;
};

const DAY = 86400000;

function tzDate(d: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const name = (c: Row | null | undefined) => (c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() : "");

async function visibleMeeting(ctx: ActionCtx, id: unknown): Promise<Row> {
  const { data } = await ctx.db.from("meetings").select("*").eq("id", Number(id)).maybeSingle();
  if (!data) throw new ActionError(404, "Meeting not found");
  if (data.is_private) throw new ActionError(403, "Private session. Not processed.");
  return data;
}

async function meetingBrief(meetingId: number): Promise<string> {
  const m: Row = must(await admin.from("meetings").select("id, title, started_at, summary_en").eq("id", meetingId).single(), "meeting");
  const tasks: Row[] = must(await admin.from("tasks").select("text, direction, due_date, status").eq("meeting_id", meetingId), "tasks") ?? [];
  const decisions: Row[] = must(await admin.from("meeting_decisions").select("text").eq("meeting_id", meetingId), "decisions") ?? [];
  const parts: Row[] = must(await admin.from("meeting_participants").select("display_name, email, role").eq("meeting_id", meetingId), "participants") ?? [];
  return [
    `Meeting ${m.id}: ${m.title} on ${String(m.started_at ?? "").slice(0, 10)}`,
    `Participants: ${parts.map((p) => `${p.display_name}${p.role === "self" ? " (you)" : ""}`).join(", ")}`,
    `Summary: ${m.summary_en?.one_liner ?? "none"}`,
    ...(m.summary_en?.topics ?? []).map((t: Row) => `- ${t.title}: ${(t.bullets ?? []).join("; ")}`),
    `Promises:\n${tasks.map((t) => `- [${t.direction}, ${t.status}${t.due_date ? `, due ${String(t.due_date).slice(0, 10)}` : ""}] ${t.text}`).join("\n") || "- none"}`,
    `Decisions:\n${decisions.map((d) => `- ${d.text}`).join("\n") || "- none"}`,
  ].join("\n");
}

// ---------- process_meeting ----------
export async function processMeetingAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  if (m.status === "processing" && !b.force) return { queued: false, status: "processing" };
  if (!m.transcript_text) throw new ActionError(400, "No transcript yet. Sync this meeting from Wispr first.");
  if (hasApiKey()) {
    await admin.from("meetings").update({ status: "processing" }).eq("id", m.id);
    EdgeRuntime.waitUntil(processMeeting(edgePipelineContext(), m.id));
  } else {
    await helper("/process", { meeting_id: m.id, force: !!b.force }, 15000);
  }
  return { queued: true, status: "processing" };
}

// ---------- deep_analysis ----------
/** Re-run the main analysis with Opus and a more comprehensive brief. The app asks for confirmation first; edits are kept. */
export async function deepAnalysisAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  if (m.status === "processing") throw new ActionError(409, "This meeting is being processed. Try again in a minute.");
  if (!m.transcript_text) throw new ActionError(400, "No transcript yet. Sync this meeting from Wispr first.");
  await admin.from("meetings").update({ status: "processing" }).eq("id", m.id);
  if (hasApiKey()) EdgeRuntime.waitUntil(processMeeting(edgePipelineContext(), m.id, { deep: true }));
  else await helper("/process", { meeting_id: m.id, deep: true }, 15000);
  return { queued: true, status: "processing" };
}

// ---------- private_analyse ----------
/** Analyse a private session. Needs a valid unlock token and always runs on the local Claude CLI through the helper. */
export async function privateAnalyseAction(ctx: ActionCtx, b: Row) {
  const { data: ok } = await ctx.db.rpc("private_touch", { p_token: String(b.token ?? "") });
  if (!ok) throw new ActionError(403, "Locked. Enter your passcode again.");
  const { data } = await admin.from("meetings").select("id, owner_sales_id, is_private").eq("id", Number(b.meeting_id)).maybeSingle();
  if (!data || !data.is_private || data.owner_sales_id !== ctx.sale.id) throw new ActionError(404, "Not found");
  await admin.from("private_analyses").upsert({ meeting_id: data.id, status: "pending", error: null }, { onConflict: "meeting_id" });
  await helper("/process", { meeting_id: data.id, force: true }, 15000);
  return { queued: true };
}

// ---------- private_passkey ----------
/**
 * Passkey unlock for the Private area (WebAuthn platform authenticator, Touch ID or the Mac login). Steps:
 * register_options / register (first passkey is open to the signed-in user, later ones need an unlocked vault),
 * auth_options / auth (verifies the signed assertion, then issues the 15 minute unlock token).
 */
export async function privatePasskeyAction(ctx: ActionCtx, b: Row) {
  const me = ctx.sale.id as number;
  const step = String(b.step ?? "");
  const newChallenge = async (kind: "register" | "auth") => {
    const challenge = generateToken(32);
    await admin.from("private_challenges").delete().lt("expires_at", new Date().toISOString());
    must(await admin.from("private_challenges").insert({ challenge, sales_id: me, kind, expires_at: new Date(Date.now() + 5 * 60000).toISOString() }), "challenge");
    return challenge;
  };
  const takeChallenge = async (challenge: string, kind: "register" | "auth") => {
    const { data } = await admin.from("private_challenges").select("challenge, expires_at").eq("challenge", challenge).eq("sales_id", me).eq("kind", kind).maybeSingle();
    await admin.from("private_challenges").delete().eq("challenge", challenge);
    if (!data || new Date(data.expires_at).getTime() < Date.now()) throw new ActionError(400, "That check expired. Try again.");
  };
  const issueToken = async () => {
    await admin.from("private_unlocks").delete().lt("expires_at", new Date().toISOString());
    const row = must(
      await admin.from("private_unlocks").insert({ sales_id: me, expires_at: new Date(Date.now() + 15 * 60000).toISOString() }).select("token, expires_at").single(),
      "unlock",
    );
    return { token: row.token as string, expires_at: row.expires_at as string };
  };
  const keys: Row[] = must(await admin.from("private_passkeys").select("id, credential_id, public_key, rp_id, sign_count").eq("sales_id", me), "passkeys") ?? [];

  switch (step) {
    case "register_options": {
      if (keys.length) {
        const { data: ok } = await ctx.db.rpc("private_touch", { p_token: String(b.token ?? "") });
        if (!ok) throw new ActionError(403, "Unlock first to add another passkey.");
      }
      return { challenge: await newChallenge("register"), credential_ids: keys.map((k) => k.credential_id) };
    }
    case "register": {
      if (keys.length) {
        const { data: ok } = await ctx.db.rpc("private_touch", { p_token: String(b.token ?? "") });
        if (!ok) throw new ActionError(403, "Unlock first to add another passkey.");
      }
      await takeChallenge(String(b.challenge), "register");
      let rpId: string;
      try {
        ({ rpId } = await verifyRegistration({ clientDataJSON: String(b.client_data), authenticatorData: String(b.authenticator_data), challenge: String(b.challenge) }));
      } catch (e) {
        throw new ActionError(400, e instanceof Error ? e.message : "Could not register the passkey");
      }
      must(
        await admin.from("private_passkeys").insert({ sales_id: me, credential_id: String(b.credential_id), public_key: String(b.public_key), rp_id: rpId }),
        "save passkey",
      );
      return { ...(await issueToken()), registered: true };
    }
    case "auth_options": {
      if (!keys.length) throw new ActionError(404, "No passkey yet", "no_passkey");
      return { challenge: await newChallenge("auth"), credential_ids: keys.map((k) => k.credential_id) };
    }
    case "auth": {
      await takeChallenge(String(b.challenge), "auth");
      const key = keys.find((k) => k.credential_id === String(b.credential_id));
      if (!key) throw new ActionError(403, "Unknown passkey");
      let result;
      try {
        result = await verifyAssertion({
          clientDataJSON: String(b.client_data),
          authenticatorData: String(b.authenticator_data),
          signature: String(b.signature),
          publicKey: key.public_key,
          challenge: String(b.challenge),
          rpId: key.rp_id,
          storedSignCount: Number(key.sign_count ?? 0),
        });
      } catch (e) {
        throw new ActionError(403, e instanceof Error ? e.message : "Passkey check failed");
      }
      await admin.from("private_passkeys").update({ sign_count: result.signCount }).eq("id", key.id);
      return issueToken();
    }
    default:
      throw new ActionError(400, "Unknown step");
  }
}

// ---------- split_meeting (two calls in one recording, by hand) ----------
export async function splitMeetingAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  if (m.status === "processing") throw new ActionError(409, "This meeting is being processed. Try again in a minute.");
  if (!m.transcript_text) throw new ActionError(400, "No transcript to split.");
  const offset = lineOffsetFor(m.transcript_text, String(b.snippet ?? ""), Number(b.nth ?? 0));
  if (offset == null) throw new ActionError(400, "Could not find that line in the transcript.");
  let events: Row[] = [];
  try {
    events = await overlappingEvents(admin, m);
  } catch {
    // no calendar data: the time is placed from the transcript position
  }
  let second_id: number;
  try {
    ({ second_id } = await applySplit(admin, m.id, { offset, events: events as never, derived: DERIVED_TABLES }));
  } catch (e) {
    throw new ActionError(400, e instanceof Error ? e.message : String(e));
  }
  for (const id of [m.id, second_id]) {
    if (hasApiKey()) {
      await admin.from("meetings").update({ status: "processing" }).eq("id", id);
      if (id === m.id) EdgeRuntime.waitUntil(processMeeting(edgePipelineContext(), id).then(() => processMeeting(edgePipelineContext(), second_id)));
    } else {
      await helper("/process", { meeting_id: id }, 15000);
    }
  }
  return { first_id: m.id, second_id };
}

// ---------- ask ----------
/** Same question, same scope, nothing changed since: reuse the stored answer (T08). */
async function cachedAsk(ctx: ActionCtx, question: string, scope: Row, tz: string): Promise<Row | null> {
  const { data } = await ctx.db
    .from("asks")
    .select("id, answer_md, sources, scope, created_at")
    .eq("sales_id", ctx.sale.id)
    .eq("question", question)
    .order("created_at", { ascending: false })
    .limit(5);
  const hit = (data ?? []).find((r: Row) => JSON.stringify(r.scope ?? {}) === JSON.stringify(scope));
  if (!hit) return null;
  if (tzDate(new Date(hit.created_at), tz) !== tzDate(new Date(), tz)) return null; // "late" and "this month" depend on today
  for (const table of ["meetings", "tasks"]) {
    const { data: latest } = await ctx.db.from(table).select("updated_at").order("updated_at", { ascending: false }).limit(1);
    if (latest?.[0]?.updated_at && latest[0].updated_at > hit.created_at) return null;
  }
  return { answer_md: hit.answer_md, sources: hit.sources, ask_id: hit.id, cached: true };
}

/** Turn [m:<id>@<sec>] markers into sources quoted from the transcript chunks; drop markers that point nowhere. */
async function buildSources(ctx: ActionCtx, answer: string, chunks: Row[]) {
  const titles = new Map<number, Row>();
  for (const c of chunks) titles.set(c.meeting_id, { title: c.meeting_title, date: c.started_at });
  const sources: Row[] = [];
  const seen = new Set<string>();
  for (const m of answer.matchAll(/\[m:(\d+)@(\d+)\]/g)) {
    const mid = Number(m[1]);
    const sec = Number(m[2]);
    const key = `${mid}@${sec}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let inMeeting = chunks.filter((c) => c.meeting_id === mid);
    let meta = titles.get(mid);
    if (!meta) {
      const { data } = await ctx.db.from("meetings").select("title, started_at, is_private").eq("id", mid).maybeSingle();
      if (!data || data.is_private) {
        answer = answer.split(m[0]).join("");
        continue;
      }
      meta = { title: data.title, date: data.started_at };
    }
    if (!inMeeting.length) {
      // answers built from the tables: quote the transcript chunk around the cited second
      const { data } = await ctx.db.from("meeting_chunks").select("meeting_id, start_sec, end_sec, text, text_en").eq("meeting_id", mid).order("chunk_index");
      inMeeting = data ?? [];
    }
    const chunk =
      inMeeting.find((c) => (c.start_sec ?? 0) <= sec && sec <= (c.end_sec ?? 0)) ??
      [...inMeeting].sort((a, b2) => Math.abs((a.start_sec ?? 0) - sec) - Math.abs((b2.start_sec ?? 0) - sec))[0];
    const text = quoteAt(String(chunk?.text ?? ""), sec) || String(chunk?.text ?? "");
    sources.push({
      meeting_id: mid,
      meeting_title: meta.title,
      date: meta.date ?? null,
      ts_sec: sec,
      quote: text.length > 280 ? text.slice(0, 277) + "..." : text,
    });
  }
  return { answer, sources };
}

async function saveAsk(ctx: ActionCtx, question: string, answer: string, sources: Row[], scope: Row) {
  const { data } = await ctx.db.from("asks").insert({ sales_id: ctx.sale.id, question, answer_md: answer, sources, scope }).select("id").single();
  return data?.id;
}

export async function askAction(ctx: ActionCtx, b: Row) {
  const question = String(b.question ?? "").trim();
  if (!question) throw new ActionError(400, "Ask a question");
  const scope = b.scope ?? {};
  const tz = ctx.sale.timezone || "Asia/Kolkata";

  const cached = await cachedAsk(ctx, question, scope, tz);
  if (cached) return cached;

  // 1. Questions the tables can answer: queries and a template, no model
  const contacts: Row[] = must(await ctx.db.from("contacts").select("id, first_name, last_name, company_id, status"), "contacts") ?? [];
  const routed = await routeAsk({ db: ctx.db, question, scope, today: tzDate(new Date(), tz), tz, contacts });
  if (routed) {
    const built = await buildSources(ctx, noEmDash(routed.answer), []);
    return { answer_md: built.answer, sources: built.sources, ask_id: await saveAsk(ctx, question, built.answer, built.sources, scope), route: routed.route };
  }

  // 2. Open question: top 8 transcript chunks plus one Sonnet call
  const [emb] = await embedViaFunction([question]);
  const { data: hits, error } = await ctx.db.rpc("match_meeting_chunks", {
    query_embedding: JSON.stringify(emb),
    match_count: 8,
    filter_contact_id: scope.contact_id ?? null,
    filter_company_id: scope.company_id ?? null,
    filter_folder_id: scope.folder_id ?? null,
    filter_since: scope.since ?? null,
    filter_until: scope.until ?? null,
  });
  if (error) throw new Error(`Search failed: ${error.message}`);
  const chunks: Row[] = hits ?? [];

  // structured context: open promises with people named in the question or in scope
  const q = question.toLowerCase();
  const named = contacts.filter((c) => c.first_name && c.first_name.length >= 3 && q.includes(c.first_name.toLowerCase()));
  const contactIds = [...new Set([...named.map((c) => c.id), ...(scope.contact_id ? [Number(scope.contact_id)] : [])])];
  let tasks: Row[] = [];
  if (contactIds.length || scope.company_id) {
    let tq = ctx.db.from("tasks").select("text, direction, due_date, status, meeting_id, contact_id").neq("status", "dropped").limit(40);
    tq = contactIds.length ? tq.in("contact_id", contactIds) : tq.eq("company_id", Number(scope.company_id));
    tasks = must(await tq, "tasks") ?? [];
  }
  const prices: Row[] = /price|budget|rate|charge|cost|lakh|money|paise|kitna/i.test(question)
    ? must(await ctx.db.from("price_mentions").select("text, amount, currency, kind, meeting_id, evidence_ts_sec").limit(40), "prices") ?? []
    : [];

  const context = [
    chunks.length ? "Meeting excerpts:" : "No meeting excerpts matched.",
    ...chunks.map(
      (c) =>
        `[m:${c.meeting_id}@${c.start_sec ?? 0}] ${c.meeting_title} (${String(c.started_at ?? "").slice(0, 10)}, at ${formatClock(c.start_sec ?? 0)})\n${c.text}`,
    ),
    tasks.length
      ? `Promises with these people:\n${tasks.map((t) => `- [m:${t.meeting_id}@0] ${t.direction} ${t.status}${t.due_date ? ` due ${String(t.due_date).slice(0, 10)}` : ""}: ${t.text}`).join("\n")}`
      : "",
    prices.length
      ? `Money mentioned on calls:\n${prices.map((p) => `- [m:${p.meeting_id}@${p.evidence_ts_sec ?? 0}] ${p.kind}: ${p.text}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  let used = { input: 0, output: 0 };
  const res = await ctx.llm({
    model: "sonnet",
    label: "ask",
    system: ASK_SYSTEM,
    prompt: `Today: ${tzDate(new Date(), tz)}\n\nContext:\n${context}\n\nQuestion: ${question}`,
    maxTokens: 4000,
    onUsage: (u) => (used = u),
  });
  await admin
    .from("sync_runs")
    .insert({ source: "ask", finished_at: new Date().toISOString(), meetings_seen: 0, meetings_new: 0, log: `tokens in=${used.input} out=${used.output}\nask sonnet in=${used.input} out=${used.output}` });
  const built = await buildSources(ctx, noEmDash(res.text ?? ""), chunks);
  return { answer_md: built.answer, sources: built.sources, ask_id: await saveAsk(ctx, question, built.answer, built.sources, scope) };
}

/** The transcript line said at (or just before) `sec`, plus the next line, from a chunk with "[mm:ss] Name: text" lines. */
function quoteAt(chunkText: string, sec: number): string {
  const lines = chunkText.split("\n");
  const toSec = (l: string) => {
    const m = l.match(/^\[(\d+):(\d{2})(?::(\d{2}))?\]/);
    if (!m) return null;
    return m[3] != null ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  };
  let idx = -1;
  lines.forEach((l, i) => {
    const t = toSec(l);
    if (t != null && t <= sec) idx = i;
  });
  if (idx < 0) return "";
  return lines.slice(idx, idx + 2).join("\n");
}

// ---------- drafts ----------
export async function draftFollowUpAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const { data: existing } = await ctx.db
    .from("drafts")
    .select("*")
    .eq("meeting_id", m.id)
    .eq("kind", "email")
    .eq("status", "draft")
    .is("task_id", null)
    .order("id", { ascending: false })
    .limit(1);
  let draft: Row | null = existing?.[0] ?? null;
  if (!draft) {
    const r = await draftRecapAndEmail({ db: admin, llm: ctx.llm, appUrl: ctx.appUrl }, m.id, {
      oneLiner: m.summary_en?.one_liner ?? "",
      topics: m.summary_en?.topics ?? [],
      constraints: [],
      mainContactId: null,
    });
    draft = must(await admin.from("drafts").select("*").eq("id", r.draft_id).single(), "draft");
    if (!b.tone) return { draft };
  }
  if (!b.tone && !b.previous) return { draft };
  const tone = { shorter: "Make it shorter, about half the length.", warmer: "Make it warmer and more personal.", more_formal: "Make it more formal and polished." }[
    b.tone as string
  ] ?? "Polish it.";
  const res = noEmDash(
    await ctx.llm({
      model: "sonnet",
      label: "rewrite",
      system: FOLLOW_UP_REWRITE_SYSTEM,
      prompt: `${tone}\n\nSubject: ${draft!.subject ?? ""}\n\n${b.previous ?? draft!.body_md ?? ""}`,
      schema: EMAIL_SCHEMA,
      maxTokens: 4000,
    }),
  );
  const updated = must(
    await admin.from("drafts").update({ subject: res.subject, body_md: res.body_md }).eq("id", draft!.id).select("*").single(),
    "update draft",
  );
  return { draft: updated };
}

export async function draftRecapAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const { data: rows } = await ctx.db.from("recaps").select("id, token, status").eq("meeting_id", m.id).neq("status", "revoked").order("id", { ascending: false }).limit(1);
  if (rows?.[0]) return { recap_id: rows[0].id, token: rows[0].token };
  const r = await draftRecapAndEmail({ db: admin, llm: ctx.llm, appUrl: ctx.appUrl }, m.id, {
    oneLiner: m.summary_en?.one_liner ?? "",
    topics: m.summary_en?.topics ?? [],
    constraints: [],
    mainContactId: null,
  });
  return { recap_id: r.recap_id, token: r.token };
}

export async function draftProposalAction(ctx: ActionCtx, b: Row) {
  let dealId: number | null = b.deal_id ? Number(b.deal_id) : null;
  let companyId: number | null = b.company_id ? Number(b.company_id) : null;
  const meetingIds = new Set<number>();
  if (b.meeting_id) {
    const m = await visibleMeeting(ctx, b.meeting_id);
    meetingIds.add(m.id);
    dealId ??= m.deal_id;
    companyId ??= m.company_id;
  }
  let deal: Row | null = null;
  if (dealId) {
    deal = (await ctx.db.from("deals").select("*").eq("id", dealId).maybeSingle()).data;
    companyId ??= deal?.company_id ?? null;
  }
  const company: Row | null = companyId ? (await ctx.db.from("companies").select("id, name, sector, description").eq("id", companyId).maybeSingle()).data : null;
  if (companyId) {
    const { data } = await ctx.db.from("meetings").select("id").eq("company_id", companyId).eq("is_private", false).order("started_at", { ascending: false }).limit(4);
    for (const r of data ?? []) meetingIds.add(r.id);
  }
  if (!meetingIds.size) throw new ActionError(400, "No calls found for this deal or company yet.");
  const ids = [...meetingIds];
  const briefs = await Promise.all(ids.map((id) => meetingBrief(id)));
  const prices: Row[] = must(await ctx.db.from("price_mentions").select("text, amount, currency, kind").in("meeting_id", ids), "prices") ?? [];
  const upsell: Row[] = must(await ctx.db.from("upsell_opportunities").select("title, rationale, est_value, currency").in("meeting_id", ids).neq("status", "dismissed"), "upsell") ?? [];
  const res = noEmDash(
    await ctx.llm({
      model: "opus",
      label: "proposal",
      system: PROPOSAL_SYSTEM,
      prompt: [
        `Client: ${company?.name ?? "unknown"}${company?.sector ? ` (${company.sector})` : ""}`,
        deal ? `Deal: ${deal.name}, stage ${deal.stage}${deal.amount ? `, amount ${deal.amount} ${deal.currency ?? ""}` : ""}` : "",
        `Template: ${b.template_key ?? "build project"}`,
        `From: ${name(ctx.sale)}`,
        `Calls:\n${briefs.join("\n\n")}`,
        `Money mentioned:\n${prices.map((p) => `- ${p.kind}: ${p.text}`).join("\n") || "- none"}`,
        `Upsell ideas:\n${upsell.map((u) => `- ${u.title}: ${u.rationale ?? ""}${u.est_value ? ` (${u.est_value} ${u.currency ?? ""})` : ""}`).join("\n") || "- none"}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      schema: PROPOSAL_SCHEMA,
      maxTokens: 12000,
    }),
  );
  const row = must(
    await admin
      .from("proposals")
      .insert({
        deal_id: dealId,
        company_id: companyId,
        meeting_ids: ids,
        template_key: b.template_key ?? "build",
        title: res.title,
        content_md: res.content_md,
        price: res.price,
        currency: res.currency ?? "INR",
        addons: (res.addons ?? []).map((a: Row) => ({ ...a, selected: false })),
        token: generateToken(32),
        status: "draft",
      })
      .select("id")
      .single(),
    "insert proposal",
  );
  return { proposal_id: row.id };
}

async function loadTask(ctx: ActionCtx, id: unknown) {
  const { data } = await ctx.db.from("tasks").select("*").eq("id", Number(id)).maybeSingle();
  if (!data) throw new ActionError(404, "Promise not found");
  return data as Row;
}

export async function startWithAiAction(ctx: ActionCtx, b: Row) {
  const task = await loadTask(ctx, b.task_id);
  const contact = task.contact_id ? (await ctx.db.from("contacts").select("first_name, last_name, email_jsonb").eq("id", task.contact_id).maybeSingle()).data : null;
  const meeting = task.meeting_id ? await meetingBrief(task.meeting_id) : "No meeting linked.";
  const res = noEmDash(
    await ctx.llm({
      model: "sonnet",
      label: "start_with_ai",
      system: START_WITH_AI_SYSTEM,
      prompt: `Promise: ${task.text}\nType: ${task.type ?? "unknown"}\nFor: ${name(contact) || "the client"}\nDue: ${task.due_date ? String(task.due_date).slice(0, 10) : "no date"}\nEvidence: ${task.evidence_quote ?? ""}\nUser: ${name(ctx.sale)}\n\nCall context:\n${meeting}`,
      schema: START_WITH_AI_SCHEMA,
      maxTokens: 8000,
    }),
  );
  const emails = (contact?.email_jsonb ?? []).map((e: Row) => e.email).filter(Boolean);
  const draft = must(
    await admin
      .from("drafts")
      .insert({
        kind: res.kind,
        to_emails: res.kind === "email" ? emails : [],
        subject: res.subject,
        body_md: res.body_md,
        meeting_id: task.meeting_id,
        task_id: task.id,
        contact_id: task.contact_id,
        status: "draft",
      })
      .select("*")
      .single(),
    "insert draft",
  );
  await admin.from("tasks").update({ draft_id: draft.id }).eq("id", task.id);
  return { draft };
}

export async function nudgeAction(ctx: ActionCtx, b: Row) {
  const task = await loadTask(ctx, b.task_id);
  const ownerId = task.owner_contact_id ?? task.contact_id;
  const contact = ownerId ? (await ctx.db.from("contacts").select("first_name, last_name, email_jsonb").eq("id", ownerId).maybeSingle()).data : null;
  const res = noEmDash(
    await ctx.llm({
      model: "sonnet",
      label: "nudge",
      system: NUDGE_SYSTEM,
      prompt: `They promised: ${task.text}\nPerson: ${name(contact) || "them"}\nDue: ${task.due_date ? String(task.due_date).slice(0, 10) : "no date"}\nFrom: ${name(ctx.sale)}\n${task.meeting_id ? `Call context:\n${await meetingBrief(task.meeting_id)}` : ""}`,
      schema: EMAIL_SCHEMA,
      maxTokens: 2000,
    }),
  );
  const draft = must(
    await admin
      .from("drafts")
      .insert({
        kind: "message",
        to_emails: (contact?.email_jsonb ?? []).map((e: Row) => e.email).filter(Boolean),
        subject: res.subject,
        body_md: res.body_md,
        meeting_id: task.meeting_id,
        task_id: task.id,
        contact_id: ownerId,
        status: "draft",
      })
      .select("*")
      .single(),
    "insert nudge",
  );
  await admin.from("tasks").update({ last_nudged_at: new Date().toISOString() }).eq("id", task.id);
  return { draft };
}

// ---------- dossier ----------
export async function prepareDossierAction(ctx: ActionCtx, b: Row) {
  const m: Row = (await ctx.db.from("meetings").select("*").eq("id", Number(b.meeting_id)).maybeSingle()).data;
  if (!m) throw new ActionError(404, "Meeting not found");
  if (m.is_private) throw new ActionError(403, "Private session. Not processed.");
  const parts: Row[] = must(await ctx.db.from("meeting_participants").select("contact_id, display_name, role").eq("meeting_id", m.id), "participants") ?? [];
  const contactIds = parts.map((p) => p.contact_id).filter(Boolean);
  const contacts: Row[] = contactIds.length
    ? must(await ctx.db.from("contacts").select("id, first_name, last_name, title, company_id, status, network_strength, introduced_by_contact_id").in("id", contactIds), "contacts") ?? []
    : [];
  const companyIds = [...new Set([m.company_id, ...contacts.map((c) => c.company_id)].filter(Boolean))];
  const companies: Row[] = companyIds.length ? must(await ctx.db.from("companies").select("id, name").in("id", companyIds), "companies") ?? [] : [];

  // past meetings with these people or this company
  const pastIds = new Set<number>();
  if (contactIds.length) {
    const { data } = await ctx.db.from("meeting_participants").select("meeting_id").in("contact_id", contactIds);
    for (const r of data ?? []) if (r.meeting_id !== m.id) pastIds.add(r.meeting_id);
  }
  if (m.company_id) {
    const { data } = await ctx.db.from("meetings").select("id").eq("company_id", m.company_id);
    for (const r of data ?? []) if (r.id !== m.id) pastIds.add(r.id);
  }
  const past: Row[] = pastIds.size
    ? must(
        await ctx.db
          .from("meetings")
          .select("id, title, started_at")
          .in("id", [...pastIds])
          .eq("is_private", false)
          .lt("started_at", m.started_at ?? new Date().toISOString())
          .order("started_at", { ascending: false })
          .limit(5),
        "past meetings",
      ) ?? []
    : [];
  const pastIdList = past.map((p) => p.id);
  const briefs = await Promise.all(pastIdList.map((id) => meetingBrief(id)));
  const open: Row[] = contactIds.length
    ? must(await ctx.db.from("tasks").select("text, direction, due_date, status").in("contact_id", contactIds).in("status", ["open", "ready_for_review", "snoozed"]), "open tasks") ?? []
    : [];
  const cards: Row[] = pastIdList.length ? must(await ctx.db.from("scorecards").select("meeting_id, hesitations").in("meeting_id", pastIdList), "scorecards") ?? [] : [];
  const upsell: Row[] = pastIdList.length ? must(await ctx.db.from("upsell_opportunities").select("title, rationale").in("meeting_id", pastIdList).eq("status", "idea"), "upsell") ?? [] : [];
  const notes: Row[] = contactIds.length ? must(await ctx.db.from("contact_notes").select("text, date").in("contact_id", contactIds).order("date", { ascending: false }).limit(5), "notes") ?? [] : [];

  const res = noEmDash(
    await ctx.llm({
      model: "opus",
      label: "dossier",
      system: DOSSIER_SYSTEM,
      prompt: [
        `Upcoming call: ${m.title} on ${String(m.started_at ?? "").slice(0, 16)}`,
        `People: ${contacts.map((c) => `${name(c)}${c.title ? `, ${c.title}` : ""}`).join("; ") || parts.map((p) => p.display_name).join(", ")}`,
        `Past calls (newest first):\n${briefs.join("\n\n") || "none"}`,
        `Open promises with them:\n${open.map((t) => `- [${t.direction}${t.due_date ? `, due ${String(t.due_date).slice(0, 10)}` : ""}] ${t.text}`).join("\n") || "- none"}`,
        `Hesitations on past calls:\n${cards.flatMap((c) => c.hesitations ?? []).map((h: string) => `- ${h}`).join("\n") || "- none"}`,
        `Upsell ideas:\n${upsell.map((u) => `- ${u.title}: ${u.rationale ?? ""}`).join("\n") || "- none"}`,
        `Notes:\n${notes.map((n) => `- ${String(n.date ?? "").slice(0, 10)} ${String(n.text ?? "").slice(0, 300)}`).join("\n") || "- none"}`,
      ].join("\n\n"),
      schema: DOSSIER_SCHEMA,
      maxTokens: 6000,
    }),
  );
  const lastMet = new Map<number, string>();
  if (contactIds.length && pastIdList.length) {
    const { data } = await ctx.db.from("meeting_participants").select("contact_id, meeting_id").in("contact_id", contactIds).in("meeting_id", pastIdList);
    for (const r of data ?? []) {
      const when = past.find((p) => p.id === r.meeting_id)?.started_at;
      if (when && (!lastMet.get(r.contact_id) || when > lastMet.get(r.contact_id)!)) lastMet.set(r.contact_id, when);
    }
  }
  const introducers = contacts.map((c) => c.introduced_by_contact_id).filter(Boolean);
  const intro: Row[] = introducers.length ? must(await ctx.db.from("contacts").select("id, first_name, last_name").in("id", introducers), "introducers") ?? [] : [];
  const content = {
    who: contacts.map((c) => ({
      contact_id: c.id,
      name: name(c),
      role: c.title ?? null,
      company: companies.find((x) => x.id === c.company_id)?.name ?? null,
      introduced_by: name(intro.find((x) => x.id === c.introduced_by_contact_id)) || null,
      last_met: lastMet.get(c.id) ?? null,
      strength: c.network_strength ?? null,
      status: c.status ?? null,
    })),
    since_last_time: (res.since_last_time ?? []).map((s: Row) => ({ text: s.text, source: s.source, meeting_id: s.meeting_id ?? null })),
    last_call_one_liner: res.last_call_one_liner ?? null,
    decisions: res.decisions ?? [],
    bring_this: res.bring_this ?? [],
    hesitations: res.hesitations ?? [],
    upsell: res.upsell ?? [],
  };
  must(
    await admin.from("dossiers").upsert({ meeting_id: m.id, content, prepared_at: new Date().toISOString() }, { onConflict: "meeting_id" }),
    "save dossier",
  );
  return { content };
}

export async function pushPrepAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const { data: d } = await ctx.db.from("dossiers").select("id").eq("meeting_id", m.id).maybeSingle();
  if (!d) await prepareDossierAction(ctx, b);
  const res = await helper("/push-prep", { meeting_id: m.id }, 300000);
  if (res.ok) await admin.from("dossiers").update({ pushed_to_wispr_at: new Date().toISOString() }).eq("meeting_id", m.id);
  return { ok: !!res.ok };
}

export async function wisprFolderSyncAction(ctx: ActionCtx, b: Row) {
  const ids: unknown[] = Array.isArray(b.meeting_ids) ? b.meeting_ids : [];
  if (!ids.length || !b.folder_external_id) throw new ActionError(400, "meeting_ids and folder_external_id required");
  const ext: string[] = [];
  for (const id of ids) {
    const m = await visibleMeeting(ctx, id); // refuses private meetings
    if (m.external_id) ext.push(String(m.external_id));
  }
  if (!ext.length) return { ok: false };
  const res = await helper("/wispr-folder", { meeting_ids: ext, folder_id: String(b.folder_external_id), add: !!b.add }, 300000);
  return { ok: !!res.ok };
}

// ---------- daily brief and weekly digest (computed in code, no model call) ----------
export async function dailyBriefAction(ctx: ActionCtx, b: Row) {
  const tz = ctx.sale.timezone || "Asia/Kolkata";
  const date: string = b.date ?? tzDate(new Date(), tz);
  const dayStart = new Date(`${date}T00:00:00+05:30`);
  const dayEnd = new Date(dayStart.getTime() + DAY);
  const tasks: Row[] = must(
    await ctx.db.from("tasks").select("id, text, due_date, direction, status, meeting_id, contact_id, done_date").neq("status", "dropped"),
    "tasks",
  ) ?? [];
  const contacts: Row[] = must(await ctx.db.from("contacts").select("id, first_name, last_name, status, last_seen, next_follow_up"), "contacts") ?? [];
  const meetings: Row[] = must(
    await ctx.db.from("meetings").select("id, title, started_at, status").eq("is_private", false).gte("started_at", dayStart.toISOString()).lt("started_at", dayEnd.toISOString()),
    "meetings",
  ) ?? [];
  const cName = (id: number | null) => name(contacts.find((c) => c.id === id)) || null;
  const link = (t: Row) => (t.meeting_id ? `/meetings/${t.meeting_id}/show` : null);
  const open = tasks.filter((t) => t.status === "open" || t.status === "ready_for_review");
  const due = (t: Row) => (t.due_date ? String(t.due_date).slice(0, 10) : null);
  const late = (t: Row) => (due(t) ? Math.round((Date.parse(date) - Date.parse(due(t)!)) / DAY) : 0);

  const content = {
    date,
    blockers: open
      .filter((t) => t.direction !== "they_owe" && due(t) && due(t)! < date)
      .sort((a, c) => late(c) - late(a))
      .slice(0, 8)
      .map((t) => ({ text: t.text, source: "meeting", link: link(t), meta: `${late(t)} days late` })),
    today: [
      ...meetings.map((m) => ({ text: m.title, source: "calendar", link: `/meetings/${m.id}/show`, meta: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(m.started_at)) })),
      ...open.filter((t) => due(t) === date && t.direction !== "they_owe").map((t) => ({ text: t.text, source: "meeting", link: link(t), meta: "Due today" })),
    ],
    follow_ups: [
      ...open
        .filter((t) => t.direction === "they_owe" && due(t) && due(t)! <= date)
        .map((t) => ({ text: `Waiting on ${cName(t.contact_id) ?? "them"}: ${t.text}`, source: "meeting", link: link(t), meta: late(t) > 0 ? `${late(t)} days late` : "Due today" })),
      ...contacts
        .filter((c) => c.next_follow_up && c.next_follow_up <= date)
        .map((c) => ({ text: `Follow up with ${name(c)}`, source: "manual", link: `/contacts/${c.id}/show`, meta: c.next_follow_up })),
    ].slice(0, 10),
    going_cold: contacts
      .filter((c) => (c.status === "hot" || c.status === "warm") && c.last_seen && Date.parse(date) - Date.parse(c.last_seen) > 21 * DAY)
      .map((c) => ({ text: `${name(c)} has gone quiet`, source: "manual", link: `/contacts/${c.id}/show`, meta: `${Math.round((Date.parse(date) - Date.parse(c.last_seen)) / DAY)} days since last call` }))
      .slice(0, 6),
    wins: tasks
      .filter((t) => t.status === "done" && t.done_date && Date.parse(t.done_date) >= dayStart.getTime() - DAY && Date.parse(t.done_date) < dayEnd.getTime())
      .map((t) => ({ text: `Done: ${t.text}`, source: "meeting", link: link(t), meta: null }))
      .slice(0, 6),
  };
  await admin.from("briefs").delete().eq("sales_id", ctx.sale.id).eq("kind", "daily").eq("period_start", date);
  await admin.from("briefs").insert({ sales_id: ctx.sale.id, kind: "daily", period_start: date, content });
  return { content };
}

export async function weeklyDigestAction(ctx: ActionCtx, b: Row) {
  const tz = ctx.sale.timezone || "Asia/Kolkata";
  let weekStart: string = b.week_start;
  if (!weekStart) {
    const today = new Date(`${tzDate(new Date(), tz)}T00:00:00Z`);
    const dow = (today.getUTCDay() + 6) % 7; // Monday = 0
    weekStart = new Date(today.getTime() - dow * DAY).toISOString().slice(0, 10);
  }
  const start = new Date(`${weekStart}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 7 * DAY);
  const nextEnd = new Date(end.getTime() + 7 * DAY);
  const meetings: Row[] = must(
    await ctx.db.from("meetings").select("id, title, started_at, duration_min, status").eq("is_private", false).gte("started_at", start.toISOString()).lt("started_at", nextEnd.toISOString()),
    "meetings",
  ) ?? [];
  const thisWeek = meetings.filter((m) => Date.parse(m.started_at) < end.getTime() && m.status !== "scheduled");
  const ids = thisWeek.map((m) => m.id);
  const cards: Row[] = ids.length ? must(await ctx.db.from("scorecards").select("meeting_id, overall, coaching").in("meeting_id", ids), "scorecards") ?? [] : [];
  const scored = cards.filter((c) => c.overall != null).sort((a, c) => c.overall - a.overall);
  const title = (id: number) => thisWeek.find((m) => m.id === id)?.title ?? "";
  const tasks: Row[] = ids.length ? must(await ctx.db.from("tasks").select("id, status, direction, due_date").in("meeting_id", ids), "tasks") ?? [] : [];
  const mine = tasks.filter((t) => t.direction === "i_owe");
  const allOpenMine: Row[] = must(await ctx.db.from("tasks").select("id").eq("direction", "i_owe").eq("status", "open").lt("due_date", new Date().toISOString()), "late") ?? [];
  const prices: Row[] = ids.length ? must(await ctx.db.from("price_mentions").select("text, meeting_id").in("meeting_id", ids), "prices") ?? [] : [];
  const deals: Row[] = must(await ctx.db.from("deals").select("id, name, stage, stage_entered_at").gte("stage_entered_at", start.toISOString()).lt("stage_entered_at", end.toISOString()), "deals") ?? [];
  const contacts: Row[] = must(await ctx.db.from("contacts").select("id, first_name, last_name, first_seen, last_seen, status"), "contacts") ?? [];
  const next = meetings.filter((m) => Date.parse(m.started_at) >= end.getTime());
  const dossiers: Row[] = next.length ? must(await ctx.db.from("dossiers").select("meeting_id").in("meeting_id", next.map((m) => m.id)), "dossiers") ?? [] : [];
  const weakest = scored[scored.length - 1];
  const content = {
    week_start: weekStart,
    calls: thisWeek.length,
    hours: Math.round((thisWeek.reduce((n, m) => n + (m.duration_min ?? 0), 0) / 60) * 10) / 10,
    top_calls: scored.slice(0, 3).map((c) => ({ meeting_id: c.meeting_id, title: title(c.meeting_id), score: c.overall })),
    weakest_call: weakest && scored.length > 1
      ? { meeting_id: weakest.meeting_id, title: title(weakest.meeting_id), score: weakest.overall, tip: weakest.coaching?.[0] ?? "" }
      : null,
    promises: { made: mine.length, kept: mine.filter((t) => t.status === "done").length, late: allOpenMine.length },
    money: prices.slice(0, 8).map((p) => ({ text: p.text, meeting_id: p.meeting_id })),
    deals_moved: deals.map((d) => ({ deal_id: d.id, name: d.name, stage: d.stage })),
    new_people: contacts
      .filter((c) => c.first_seen && Date.parse(c.first_seen) >= start.getTime() && Date.parse(c.first_seen) < end.getTime())
      .map((c) => ({ contact_id: c.id, name: name(c) })),
    went_cold: contacts
      .filter((c) => (c.status === "hot" || c.status === "warm") && c.last_seen && end.getTime() - Date.parse(c.last_seen) > 21 * DAY)
      .map((c) => ({ contact_id: c.id, name: name(c), days: Math.round((end.getTime() - Date.parse(c.last_seen)) / DAY) })),
    next_week: next.map((m) => ({
      meeting_id: m.id,
      title: m.title,
      date: m.started_at,
      prep_ready: dossiers.some((d) => d.meeting_id === m.id),
    })),
  };
  await admin.from("briefs").delete().eq("sales_id", ctx.sale.id).eq("kind", "weekly").eq("period_start", weekStart);
  await admin.from("briefs").insert({ sales_id: ctx.sale.id, kind: "weekly", period_start: weekStart, content });
  return { content };
}

// ---------- transcript, contact ----------
export async function translateTranscriptAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const segs: Row[] = m.transcript_segments ?? [];
  if (!segs.length) throw new ActionError(400, "No transcript segments yet. Process the meeting first.");
  const todo = segs.map((s, i) => ({ s, i })).filter(({ s }) => !s.text_en);
  let batch: { s: Row; i: number }[] = [];
  let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const res = await ctx.llm({
      model: "haiku",
      label: "translate_transcript",
      system: TRANSCRIPT_TRANSLATE_SYSTEM,
      prompt: batch.map(({ s }, k) => `${k + 1}. ${s.text}`).join("\n"),
      schema: LINES_SCHEMA,
      maxTokens: 16000,
    });
    batch.forEach(({ i }, k) => {
      const t = res.translations?.[k];
      if (t) segs[i].text_en = noEmDash(t);
    });
    batch = [];
    size = 0;
  };
  for (const item of todo) {
    batch.push(item);
    size += item.s.text.length;
    if (batch.length >= 80 || size > 8000) await flush();
  }
  await flush();
  must(await admin.from("meetings").update({ transcript_segments: segs }).eq("id", m.id), "save translation");
  return { ok: true };
}

export async function summariseContactAction(ctx: ActionCtx, b: Row) {
  const c: Row = (await ctx.db.from("contacts").select("*").eq("id", Number(b.contact_id)).maybeSingle()).data;
  if (!c) throw new ActionError(404, "Contact not found");
  const company = c.company_id ? (await ctx.db.from("companies").select("name, sector").eq("id", c.company_id).maybeSingle()).data : null;
  const { data: mp } = await ctx.db.from("meeting_participants").select("meeting_id").eq("contact_id", c.id);
  const mids = [...new Set((mp ?? []).map((r: Row) => r.meeting_id))];
  const meetings: Row[] = mids.length
    ? must(await ctx.db.from("meetings").select("id, title, started_at, summary_en").in("id", mids).eq("is_private", false).order("started_at", { ascending: false }).limit(8), "meetings") ?? []
    : [];
  const tasks: Row[] = must(await ctx.db.from("tasks").select("text, direction, status, due_date").or(`contact_id.eq.${c.id},owner_contact_id.eq.${c.id}`).neq("status", "dropped").limit(30), "tasks") ?? [];
  const notes: Row[] = must(await ctx.db.from("contact_notes").select("text, date").eq("contact_id", c.id).order("date", { ascending: false }).limit(5), "notes") ?? [];
  const res = await ctx.llm({
    model: "sonnet",
    label: "summarise_contact",
    system: CONTACT_SUMMARY_SYSTEM,
    prompt: [
      `Contact: ${name(c)}${c.title ? `, ${c.title}` : ""}${company ? ` at ${company.name}` : ""}. Status: ${c.status ?? "unknown"}. ${c.relation_note ? `Relation: ${c.relation_note}` : ""}`,
      `Calls (newest first):\n${meetings.map((m) => `- ${String(m.started_at ?? "").slice(0, 10)} ${m.title}: ${m.summary_en?.one_liner ?? ""}`).join("\n") || "- none"}`,
      `Promises:\n${tasks.map((t) => `- [${t.direction}, ${t.status}${t.due_date ? `, due ${String(t.due_date).slice(0, 10)}` : ""}] ${t.text}`).join("\n") || "- none"}`,
      `Notes:\n${notes.map((n) => `- ${String(n.text ?? "").slice(0, 300)}`).join("\n") || "- none"}`,
    ].join("\n\n"),
    maxTokens: 2000,
  });
  const summary = noEmDash(String(res.text ?? "").trim());
  await admin.from("contacts").update({ ai_summary: summary, ai_summary_updated_at: new Date().toISOString() }).eq("id", c.id);
  return { summary };
}

// ---------- helper-backed jobs ----------
export async function syncNowAction() {
  const res = await helper("/sync", {}, 15000);
  return { started: !!res.started, run_id: res.run_id ?? undefined };
}

export async function openInTldrawAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const res = await helper("/tldraw", { meeting_id: m.id }, 300000);
  return { board_url: res.board_url ?? null, started: !!res.started };
}

export async function sendEmailAction(ctx: ActionCtx, b: Row) {
  const { data: d } = await ctx.db.from("drafts").select("id, status").eq("id", Number(b.draft_id)).maybeSingle();
  if (!d) throw new ActionError(404, "Draft not found");
  // PRD 10.7: sending goes through the user's Gmail OAuth, which is not connected in v1. The draft stays a draft.
  throw new ActionError(
    400,
    "Gmail is not connected yet, so nothing was sent. Copy the email for now; sending turns on once Gmail is connected in Settings.",
    "gmail_not_connected",
  );
}

export async function importTranscriptAction(ctx: ActionCtx, b: Row) {
  const title = String(b.title ?? "").trim() || "Imported call";
  if (b.text && String(b.text).trim()) {
    const r = await ingestMeeting(admin, {
      external_id: `upload-${crypto.randomUUID()}`,
      title,
      started_at: b.started_at ?? new Date().toISOString(),
      transcript_text: String(b.text),
      source: "upload",
      participants: [],
    });
    await admin.from("meetings").update({ owner_sales_id: ctx.sale.id }).eq("id", r.meeting_id);
    if (r.needs_processing) await processMeetingAction(ctx, { meeting_id: r.meeting_id }).catch(() => null);
    return { meeting_id: r.meeting_id };
  }
  if (b.share_link) {
    const res = await helper("/import-link", { share_link: b.share_link }, 600000);
    if (!res.meeting_id) throw new ActionError(400, res.error ?? "Could not import that link");
    return { meeting_id: res.meeting_id };
  }
  throw new ActionError(400, "Paste the transcript text or a Wispr share link.");
}

export async function commandAction(ctx: ActionCtx, b: Row) {
  const text = String(b.text ?? "").trim();
  if (!text) throw new ActionError(400, "Type a command");
  const res = noEmDash(
    await ctx.llm({ model: "haiku", label: "command", system: COMMAND_SYSTEM, prompt: text, schema: COMMAND_SCHEMA, maxTokens: 1000 }),
  );
  const nav = typeof res.navigate === "string" && res.navigate.startsWith("/") && !res.navigate.includes(":") ? res.navigate : undefined;
  return { reply: res.reply, ...(nav ? { navigate: nav } : {}) };
}

// ---------- client_summary ----------
/** Client-friendly suggestions only: the word upsell and internal wording never reach the client. */
function cleanIdeas(v: unknown): string[] {
  return (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter((x) => x && !/up-?sell|cross-?sell|rationale/i.test(x));
}

/** Detailed, client-safe walkthrough of the call, generated once and cached on the meeting. */
export async function clientSummaryAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  if (m.client_summary && !b.force) return { content: m.client_summary };
  if (!m.transcript_text && !(m.transcript_segments ?? []).length) {
    throw new ActionError(400, "No transcript yet. Sync this meeting from Wispr first.");
  }
  const parts: Row[] = must(await admin.from("meeting_participants").select("display_name, role, speaker_label").eq("meeting_id", m.id), "participants") ?? [];
  const self = parts.find((p) => p.role === "self");
  const others = parts.filter((p) => p.role !== "self" && p.role !== "mentioned").map((p) => p.display_name);
  const selfLabels = new Set([self?.speaker_label, self?.display_name].filter(Boolean));
  const segs = (m.transcript_segments ?? []) as Row[];
  const transcript = segs.length
    ? segs
        .map((s) => `[${formatClock(s.start_sec)}] ${selfLabels.has(s.speaker) ? `${self?.display_name} (you)` : s.speaker}: ${s.text_en ?? s.text}`)
        .join("\n")
    : String(m.transcript_text);
  const minutes = Math.max(1, Math.round(Number(m.duration_min) || (segs.length ? Number(segs[segs.length - 1].end_sec) / 60 : 0) || 10));
  const minTopics = Math.max(3, Math.round(minutes / 4));
  const ideas: Row[] = must(
    await admin.from("upsell_opportunities").select("title, rationale, evidence_quote").eq("meeting_id", m.id).neq("status", "dismissed"),
    "opportunities",
  ) ?? [];
  const res = noEmDash(
    await ctx.llm({
      model: "sonnet",
      label: "client_summary",
      system: CLIENT_SUMMARY_SYSTEM,
      prompt: `Call length: about ${minutes} minutes. Write at least ${minTopics} topics.\nOpportunities to rewrite as suggestions for the client (internal notes, never copy the wording): ${ideas.length ? ideas.map((u) => `${u.title}${u.rationale ? ` (${u.rationale})` : ""}`).join(" | ") : "none"}\n\nCall: ${m.title}, ${String(m.started_at ?? "").slice(0, 10)}\nThe CRM user is ${self?.display_name ?? "the host"} (you), first name ${(self?.display_name ?? "the host").split(" ")[0]}. Client: ${others.join(", ") || "the other person"}, first name${others.length > 1 ? "s" : ""} ${others.map((n: string) => n.split(" ")[0]).join(", ") || "unknown"}.\n\nTranscript:\n${transcript}`,
      schema: CLIENT_SUMMARY_SCHEMA,
      maxTokens: 24000,
    }),
  );
  const content = {
    tldr: res.tldr ?? null,
    sections: res.sections ?? [],
    done_so_far: res.done_so_far ?? [],
    other_ideas: cleanIdeas(res.other_ideas),
    generated_at: new Date().toISOString(),
    edited: false,
  };
  must(await admin.from("meetings").update({ client_summary: content }).eq("id", m.id).select("id").single(), "save client summary");
  await indexClientNotes(m, content);
  return { content };
}

/** Store hand-edited notes and refresh what Ask searches. */
export async function clientSummarySaveAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const c = b.content as Row;
  const content = {
    tldr: c?.tldr ? { paragraph: String(c.tldr.paragraph ?? ""), bullets: (c.tldr.bullets ?? []).map(String) } : null,
    sections: (c?.sections ?? []).map((s: Row) => ({ title: String(s.title ?? ""), paragraphs: (s.paragraphs ?? []).map(String) })),
    done_so_far: (c?.done_so_far ?? []).map(String),
    other_ideas: cleanIdeas(c?.other_ideas),
    generated_at: c?.generated_at ?? new Date().toISOString(),
    edited: true,
  };
  must(await admin.from("meetings").update({ client_summary: noEmDash(content) }).eq("id", m.id).select("id").single(), "save client summary");
  await indexClientNotes(m, content);
  return { content };
}

/** Send the approved client notes (PDF attached) to the client. Runs on the Mac, through the work Gmail. */
export async function sendNotesEmailAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const res = await helper("/send-notes", { meeting_id: m.id, mode: "client", resend: !!b.resend, email: typeof b.email === "string" ? b.email : undefined }, 600000);
  if (res.error) throw new ActionError(500, String(res.error));
  return { sent: !!res.sent, skipped: res.skipped ?? null, to: res.to ?? [], cc: res.cc ?? [], needs_email: !!res.needs_email };
}

/** Render the client notes PDF on the Mac and keep it in the client-notes bucket. */
export async function saveNotesPdfAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const res = await helper("/notes-pdf", { meeting_id: m.id }, 600000);
  if (res.error) throw new ActionError(500, String(res.error));
  return { path: String(res.path) };
}

/**
 * Make the client notes searchable by Ask: one chunk per topic in meeting_chunks, marked with
 * speaker "client_notes" so they can be replaced when the notes are regenerated or edited.
 * (A full re-process of the meeting clears all chunks; generate the notes again to restore these.)
 */
async function indexClientNotes(m: Row, content: Row) {
  must(await admin.from("meeting_chunks").delete().eq("meeting_id", m.id).eq("speaker", "client_notes"), "clear note chunks");
  const head = `Meeting notes for the client, ${m.title}, ${String(m.started_at ?? "").slice(0, 10)}`;
  const texts: string[] = [
    ...(content.sections ?? []).map((s: Row) => `${head}. ${s.title}\n${(s.paragraphs ?? []).join("\n")}`),
    ...((content.done_so_far ?? []).length ? [`${head}. What has been done so far\n${content.done_so_far.join("\n")}`] : []),
  ];
  if (!texts.length) return;
  const embeddings = await embedViaFunction(texts);
  const rows = texts.map((t, i) => ({
    meeting_id: m.id,
    chunk_index: 10000 + i,
    start_sec: 0,
    end_sec: 0,
    speaker: "client_notes",
    text: t,
    text_en: t,
    embedding: embeddings[i] ? JSON.stringify(embeddings[i]) : null,
  }));
  must(await admin.from("meeting_chunks").insert(rows), "insert note chunks");
}

// ---------- meeting_chat (T23): ask or instruct one meeting ----------
const CHAT_KINDS = ["remove_participant", "relabel_speaker", "set_attendees", "delete_promise", "edit_promise", "split_meeting", "rerun_analysis"];

/** Answers from this meeting only. Instructions come back as proposals the user confirms in the UI. */
export async function meetingChatAction(ctx: ActionCtx, b: Row) {
  const m = await visibleMeeting(ctx, b.meeting_id);
  const message = String(b.message ?? "").trim();
  if (!message) throw new ActionError(400, "Type a question or an instruction");
  const parts: Row[] = must(await admin.from("meeting_participants").select("display_name, role, speaker_label").eq("meeting_id", m.id), "participants") ?? [];
  const tasks: Row[] = must(await admin.from("tasks").select("id, text, direction, due_date, status").eq("meeting_id", m.id).neq("status", "dropped"), "tasks") ?? [];
  const segs = (m.transcript_segments ?? []) as Row[];
  let transcript = segs.length ? segs.map((s) => `[${formatClock(s.start_sec)}] ${s.speaker}: ${s.text_en ?? s.text}`).join("\n") : String(m.transcript_text ?? "");
  if (transcript.length > 150000) transcript = `${transcript.slice(0, 150000)}\n[transcript cut]`;
  const history = ((m.chat_history ?? []) as Row[]).slice(-10);
  const prompt = [
    `Call: ${m.title}, ${String(m.started_at ?? "").slice(0, 10)}`,
    `People: ${parts.filter((p) => p.role !== "mentioned").map((p) => `${p.display_name}${p.role === "self" ? " (you)" : ""}${p.speaker_label && p.speaker_label !== p.display_name ? ` [speaker label: ${p.speaker_label}]` : ""}`).join("; ") || "none"}`,
    `Recap: ${m.summary_en?.one_liner ?? "none"}\n${(m.summary_en?.topics ?? []).map((t: Row) => `- ${t.title}: ${(t.bullets ?? []).join("; ")}`).join("\n")}`,
    `Promises (id, who, text, due):\n${tasks.map((t) => `- ${t.id} [${t.direction}] ${t.text}${t.due_date ? ` (due ${String(t.due_date).slice(0, 10)})` : ""}`).join("\n") || "- none"}`,
    m.ai_feedback ? `Feedback the user gave the analysis:\n${m.ai_feedback}` : "",
    history.length ? `Earlier in this chat:\n${history.map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`).join("\n")}` : "",
    `Transcript:\n${transcript}`,
    `User message: ${message}`,
  ].filter(Boolean).join("\n\n");
  const res = noEmDash(await ctx.llm({ model: "sonnet", label: "meeting_chat", system: MEETING_CHAT_SYSTEM, prompt, schema: MEETING_CHAT_SCHEMA, maxTokens: 2000 }));
  const names = new Set(parts.map((p) => String(p.display_name).toLowerCase()));
  const taskIds = new Set(tasks.map((t) => Number(t.id)));
  const at = new Date().toISOString();
  const proposals = ((res.proposals ?? []) as Row[])
    .filter((p) => CHAT_KINDS.includes(p.kind))
    .filter((p) => p.kind !== "remove_participant" || names.has(String(p.args?.name ?? "").toLowerCase()))
    .filter((p) => !["delete_promise", "edit_promise"].includes(p.kind) || taskIds.has(Number(p.args?.task_id)))
    .map((p, i) => ({ id: `${Date.now().toString(36)}${i}`, kind: p.kind, label: String(p.label), args: p.args ?? {}, status: "pending" }));
  const reply = { role: "assistant", text: String(res.reply ?? ""), at, proposals };
  const next = [...((m.chat_history ?? []) as Row[]), { role: "user", text: message, at }, reply];
  must(await admin.from("meetings").update({ chat_history: next }).eq("id", m.id).select("id").single(), "save chat");
  return { message: reply };
}

// First-run wizard checks (Claude login, Wispr Flow connector, calendar). Answered by the local helper.
export async function setupCheckAction(_ctx: ActionCtx, b: Row) {
  const res = await helper("/setup", b, 150000);
  return { ok: !!res.ok, detail: String(res.detail ?? ""), installed: res.installed as boolean | undefined };
}

// "Change the app" builder (T25): owners and admins only. The helper does the work in a git worktree.
export async function builderAction(ctx: ActionCtx, b: Row) {
  if (!ctx.sale.administrator && !["owner", "admin"].includes(String(ctx.sale.role))) {
    throw new ActionError(403, "Only owners and admins can change the app.");
  }
  const { action: _a, ...rest } = b;
  try {
    return await helper("/builder", rest, 120000);
  } catch (e) {
    throw new ActionError(400, e instanceof Error ? e.message : String(e));
  }
}
