// One entry point for every AI action in the UI (PRD section 10).
//
// Real mode: calls the `wispr-ai` edge function. That function runs the Claude call itself when
// ANTHROPIC_API_KEY is set, or forwards to the local agent helper (scripts/agent-helper), which runs
// the same prompt through Claude Code headless (`claude -p`) with the user's subscription.
// Demo mode (FakeRest / Showcase): returns scripted answers from the demo seed so the video works
// offline. See ./demoAi.ts.
import type { Identifier } from "ra-core";
import type {
  AskSource,
  ChatMessage,
  DailyBriefContent,
  DossierContent,
  Draft,
  WeeklyDigestContent,
} from "../types";
import { getSupabaseClient } from "../../providers/supabase/supabase";

export type ClientSummary = {
  tldr?: { paragraph: string; bullets: string[] } | null;
  other_ideas?: string[];
  sections: { title: string; paragraphs: string[] }[];
  done_so_far: string[];
  generated_at?: string;
  edited?: boolean;
};

export type AiAction =
  | { action: "process_meeting"; meeting_id: Identifier; force?: boolean }
  | { action: "deep_analysis"; meeting_id: Identifier }
  | { action: "private_analyse"; meeting_id: Identifier; token: string }
  | { action: "private_passkey"; step: "register_options" | "register" | "auth_options" | "auth"; [k: string]: unknown }
  | { action: "split_meeting"; meeting_id: Identifier; snippet: string; nth?: number }
  | {
      action: "ask";
      question: string;
      scope?: {
        contact_id?: Identifier;
        company_id?: Identifier;
        folder_id?: Identifier;
        since?: string;
        until?: string;
      };
    }
  | {
      action: "draft_follow_up";
      meeting_id: Identifier;
      tone?: "shorter" | "warmer" | "more_formal";
      previous?: string;
    }
  | { action: "draft_recap"; meeting_id: Identifier }
  | {
      action: "draft_proposal";
      deal_id?: Identifier;
      company_id?: Identifier;
      meeting_id?: Identifier;
      template_key?: string;
    }
  | { action: "start_with_ai"; task_id: Identifier }
  | { action: "nudge"; task_id: Identifier }
  | { action: "prepare_dossier"; meeting_id: Identifier }
  | { action: "push_prep_to_wispr"; meeting_id: Identifier }
  | { action: "wispr_folder_sync"; meeting_ids: Identifier[]; folder_external_id: string; add: boolean }
  | { action: "daily_brief"; date?: string }
  | { action: "weekly_digest"; week_start?: string }
  | { action: "translate_transcript"; meeting_id: Identifier }
  | { action: "summarise_contact"; contact_id: Identifier }
  | { action: "sync_now" }
  | {
      action: "setup_check";
      step: "claude" | "wispr" | "calendar" | "open" | "save_profile" | "launchd_status" | "launchd_install" | "clear_demo" | "uninstall";
      confirm?: string;
      target?: "claude_login" | "connectors" | "wispr_app";
      reviewEmail?: string;
      senderGmail?: string;
    }
  | { action: "open_in_tldraw"; meeting_id: Identifier }
  | { action: "send_email"; draft_id: Identifier }
  | { action: "import_transcript"; title: string; text?: string; share_link?: string; started_at?: string }
  | { action: "client_summary"; meeting_id: Identifier; force?: boolean }
  | { action: "client_summary_save"; meeting_id: Identifier; content: ClientSummary }
  | { action: "send_notes_email"; meeting_id: Identifier; resend?: boolean; email?: string }
  | { action: "save_notes_pdf"; meeting_id: Identifier }
  | { action: "meeting_chat"; meeting_id: Identifier; message: string }
  | { action: "command"; text: string }
  | { action: "builder"; op: "state" | "start" | "cancel" | "apply" | "discard"; id?: string; request?: string; model?: "sonnet" | "opus" };

export type AiResultMap = {
  process_meeting: { queued: boolean; status: string };
  deep_analysis: { queued: boolean; status: string };
  private_analyse: { queued: boolean };
  private_passkey: { challenge?: string; credential_ids?: string[]; token?: string; expires_at?: string; registered?: boolean };
  split_meeting: { first_id: Identifier; second_id: Identifier };
  ask: { answer_md: string; sources: AskSource[]; ask_id?: Identifier };
  draft_follow_up: { draft: Draft };
  draft_recap: { recap_id: Identifier; token: string };
  draft_proposal: { proposal_id: Identifier };
  start_with_ai: { draft: Draft };
  nudge: { draft: Draft };
  prepare_dossier: { content: DossierContent };
  push_prep_to_wispr: { ok: boolean };
  wispr_folder_sync: { ok: boolean };
  daily_brief: { content: DailyBriefContent };
  weekly_digest: { content: WeeklyDigestContent };
  translate_transcript: { ok: boolean };
  summarise_contact: { summary: string };
  sync_now: { started: boolean; run_id?: Identifier };
  setup_check: { ok: boolean; detail: string; installed?: boolean };
  open_in_tldraw: { board_url: string | null; started: boolean };
  send_email: { ok: boolean; message_id?: string };
  import_transcript: { meeting_id: Identifier };
  client_summary: { content: ClientSummary };
  client_summary_save: { content: ClientSummary };
  send_notes_email: { sent: boolean; skipped: string | null; to: string[]; cc: string[]; needs_email: boolean };
  save_notes_pdf: { path: string };
  meeting_chat: { message: ChatMessage };
  command: { reply: string; navigate?: string };
  builder: any;
};

export type AiActionName = AiAction["action"];

export const isDemoMode = () =>
  typeof window !== "undefined" &&
  (window as any).__WISPR_DEMO__ === true;

export async function callAi<A extends AiAction>(
  body: A,
): Promise<AiResultMap[A["action"]]> {
  if (isDemoMode()) {
    const { demoAi } = await import("./demoAi");
    return demoAi(body) as Promise<AiResultMap[A["action"]]>;
  }
  const { data, error } = await getSupabaseClient().functions.invoke(
    "wispr-ai",
    { method: "POST", body },
  );
  if (error) {
    let message = error.message;
    try {
      const details = await (error as any).context?.json();
      if (details?.message) message = details.message;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  return data as AiResultMap[A["action"]];
}
