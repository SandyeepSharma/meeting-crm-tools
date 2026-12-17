// One endpoint for every AI action of the app (contract: src/components/atomic-crm/wispr/ai/aiClient.ts).
// Auth: the signed-in user's JWT. Model calls go to the Anthropic API when ANTHROPIC_API_KEY is set,
// else to the local agent helper (Claude Code headless with the user's subscription).
import { getSalesForUser, getUser, edgeLlm, json, jsonError, userClient } from "../_shared/wisprEdge.ts";
import * as A from "./actions.ts";

const HANDLERS: Record<string, (ctx: A.ActionCtx, body: Record<string, unknown>) => Promise<unknown>> = {
  process_meeting: A.processMeetingAction,
  deep_analysis: A.deepAnalysisAction,
  private_analyse: A.privateAnalyseAction,
  private_passkey: A.privatePasskeyAction,
  split_meeting: A.splitMeetingAction,
  ask: A.askAction,
  draft_follow_up: A.draftFollowUpAction,
  draft_recap: A.draftRecapAction,
  draft_proposal: A.draftProposalAction,
  start_with_ai: A.startWithAiAction,
  nudge: A.nudgeAction,
  prepare_dossier: A.prepareDossierAction,
  push_prep_to_wispr: A.pushPrepAction,
  wispr_folder_sync: A.wisprFolderSyncAction,
  daily_brief: A.dailyBriefAction,
  weekly_digest: A.weeklyDigestAction,
  translate_transcript: A.translateTranscriptAction,
  summarise_contact: A.summariseContactAction,
  sync_now: () => A.syncNowAction(),
  setup_check: A.setupCheckAction,
  open_in_tldraw: A.openInTldrawAction,
  send_email: A.sendEmailAction,
  import_transcript: A.importTranscriptAction,
  client_summary: A.clientSummaryAction,
  client_summary_save: A.clientSummarySaveAction,
  send_notes_email: A.sendNotesEmailAction,
  save_notes_pdf: A.saveNotesPdfAction,
  meeting_chat: A.meetingChatAction,
  command: A.commandAction,
  builder: A.builderAction,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  if (req.method !== "POST") return jsonError(405, "Method not allowed");
  const user = await getUser(req);
  if (!user) return jsonError(401, "Unauthorized");
  const sale = await getSalesForUser(user);
  if (!sale || sale.disabled) return jsonError(401, "Unauthorized");

  const body = await req.json().catch(() => ({}));
  const handler = HANDLERS[String(body?.action)];
  if (!handler) return jsonError(400, `Unknown action: ${body?.action}`);

  const ctx: A.ActionCtx = {
    db: userClient(req),
    sale,
    llm: edgeLlm(),
    appUrl: Deno.env.get("CRM_BASE_URL") || "http://localhost:5173",
  };
  const t0 = Date.now();
  try {
    const result = await handler(ctx, body);
    console.warn(`wispr-ai ${body.action} ok in ${Date.now() - t0}ms`);
    return json(result);
  } catch (e) {
    if (e instanceof A.ActionError) return jsonError(e.status, e.message, e.code ? { code: e.code } : {});
    console.error(`wispr-ai ${body.action} failed`, e);
    return jsonError(500, e instanceof Error ? e.message : String(e));
  }
});
