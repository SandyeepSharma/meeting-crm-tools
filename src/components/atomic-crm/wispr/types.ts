// Types for the Wispr CRM tables (PRD section 9.3). Mirrors supabase/schemas/01b_wispr_tables.sql.
import type { Identifier, RaRecord } from "ra-core";

type WithId = Pick<RaRecord, "id">;

export type MeetingStatus =
  "scheduled" | "synced" | "processing" | "ready" | "failed" | "private";

export type PipelineStepKey =
  | "privacy"
  | "transcript"
  | "promises"
  | "crm"
  | "recap"
  | "scorecard"
  | "map"
  | "chunks";

export type PipelineStep = {
  key: PipelineStepKey;
  label: string;
  status: "pending" | "running" | "done" | "failed" | "skipped";
  started_at?: string;
  finished_at?: string;
  ms?: number;
};

export type TranscriptSegment = {
  speaker: string;
  start_sec: number;
  end_sec: number;
  text: string;
  text_en?: string;
};

export type MeetingSummary = {
  one_liner: string;
  topics: { title: string; ts_sec: number | null; bullets: string[] }[];
};

export type MeetingParticipantBrief = {
  id: Identifier;
  contact_id: Identifier | null;
  sales_id: Identifier | null;
  name: string;
  role: string | null;
  talk_pct: number | null;
};

/** Full meeting row (table `meetings`). */
export type Meeting = {
  source: "wispr" | "upload" | "manual" | "calendar";
  external_id: string | null;
  title: string;
  started_at: string | null;
  ended_at: string | null;
  duration_min: number | null;
  owner_sales_id: Identifier | null;
  company_id: Identifier | null;
  deal_id: Identifier | null;
  meeting_type: string | null;
  language: string | null;
  share_link: string | null;
  calendar_event_id: string | null;
  wispr_summary_md: string | null;
  wispr_notes_md: string | null;
  transcript_text: string | null;
  transcript_segments: TranscriptSegment[] | null;
  summary_en: MeetingSummary | null;
  user_notes: string | null;
  client_summary?: { tldr?: { paragraph: string; bullets: string[] } | null; other_ideas?: string[]; sections: { title: string; paragraphs: string[] }[]; done_so_far: string[]; generated_at?: string; edited?: boolean } | null;
  /** What the analysis got wrong or should focus on (T23). Fed to every re-analysis. */
  ai_feedback?: string | null;
  chat_history?: ChatMessage[] | null;
  /** Storage path in the private client-notes bucket of the latest notes PDF. */
  client_notes_pdf?: string | null;
  client_notes_pdf_at?: string | null;
  is_private: boolean;
  private_reason: string | null;
  status: MeetingStatus;
  pipeline_step: string | null;
  pipeline_steps: PipelineStep[];
  processing_error: string | null;
  pipeline_version: string | null;
  est_tokens?: number | null;
  folder_ids: Identifier[];
  /** Set when the call is archived (T29). Archived calls and the people only in them are hidden from lists. */
  archived_at?: string | null;
  /** Fields changed by hand; re-processing must leave them alone. */
  edited_fields?: string[];
  created_at: string;
  updated_at: string;
} & WithId;

/** Row of the `meetings_summary` view, used by lists (getList on "meetings"). */
export type MeetingListItem = Omit<
  Meeting,
  "transcript_text" | "transcript_segments" | "wispr_summary_md" | "wispr_notes_md" | "user_notes"
> & {
  company_name: string | null;
  score: number | null;
  price_discussed: boolean | null;
  next_step_locked: boolean | null;
  nb_promises: number;
  nb_late: number;
  nb_upsell: number;
  participants: MeetingParticipantBrief[];
  contact_ids: Identifier[] | null;
  is_archived?: boolean;
};

export type MeetingParticipant = {
  meeting_id: Identifier;
  contact_id: Identifier | null;
  sales_id: Identifier | null;
  display_name: string;
  email: string | null;
  speaker_label: string | null;
  role: "self" | "organizer" | "attendee" | "speaker_only" | "mentioned" | null;
  spoke: boolean;
  talk_pct: number | null;
  label_confirmed: boolean;
} & WithId;

export type MeetingDecision = {
  meeting_id: Identifier;
  text: string;
  evidence_quote: string | null;
  evidence_ts_sec: number | null;
  edited: boolean;
} & WithId;

export type UpsellOpportunity = {
  meeting_id: Identifier | null;
  company_id: Identifier | null;
  contact_id: Identifier | null;
  title: string;
  rationale: string | null;
  evidence_quote: string | null;
  evidence_ts_sec: number | null;
  est_value: number | null;
  currency: string | null;
  status: "idea" | "pitched" | "won" | "dismissed";
  edited: boolean;
  created_at: string;
} & WithId;

export type PriceMention = {
  meeting_id: Identifier | null;
  company_id: Identifier | null;
  contact_id: Identifier | null;
  deal_id: Identifier | null;
  text: string;
  amount: number | null;
  currency: string | null;
  kind: "floor" | "ask" | "offer" | "budget" | "other";
  evidence_ts_sec: number | null;
} & WithId;

export type ExtractedEvent = {
  meeting_id: Identifier | null;
  title: string;
  event_date: string | null;
  is_approximate: boolean;
  contact_id: Identifier | null;
  company_id: Identifier | null;
} & WithId;

export type CrmChangeKind =
  | "create_contact"
  | "create_company"
  | "create_deal"
  | "update_contact_status"
  | "update_contact"
  | "move_deal_stage"
  | "set_follow_up"
  | "link_contact_company"
  | "add_relationship"
  | "link_meeting"
  | "rename_meeting"
  | "review_name";

export type CrmChangeProposal = {
  meeting_id: Identifier | null;
  kind: CrmChangeKind;
  payload: Record<string, any>;
  summary: string | null;
  status: "pending" | "accepted" | "rejected" | "auto_accepted";
  decided_by: Identifier | null;
  decided_at: string | null;
  decision_note?: string | null;
  created_at: string;
} & WithId;

export type RelationshipKind =
  | "met_with"
  | "introduced"
  | "works_with"
  | "reports_to"
  | "referred"
  | "knows"
  | "mentioned";

export type Relationship = {
  /** null means the CRM user (you) */
  from_contact_id: Identifier | null;
  to_contact_id: Identifier;
  kind: RelationshipKind;
  strength: number;
  source_meeting_id: Identifier | null;
  evidence_quote: string | null;
  created_by: string;
  created_at: string;
} & WithId;

export type ScorecardRubric = {
  name: string;
  meeting_types: string[] | null;
  criteria: {
    key: string;
    label: string;
    description: string;
    weight: number;
    scale: number;
  }[];
} & WithId;

export type ScorecardTalk = {
  speaker: string;
  contact_id?: Identifier | null;
  sales_id?: Identifier | null;
  pct: number;
  is_self?: boolean;
  questions?: number | null;
  longest_monologue_sec?: number | null;
  filler_per_min?: number | null;
};

export type Scorecard = {
  meeting_id: Identifier;
  rubric_id: Identifier | null;
  overall: number | null;
  dims: Record<string, { score: number; why: string }> | null;
  talk: ScorecardTalk[] | null;
  questions_by_owner: number | null;
  longest_monologue_sec: number | null;
  price_discussed: boolean | null;
  next_step_locked: boolean | null;
  next_step_date: string | null;
  hesitations: string[] | null;
  coaching: string[] | null;
  reflection_question: string | null;
} & WithId;

export type MomentKind =
  | "interest"
  | "hesitation"
  | "objection"
  | "pricing"
  | "commitment"
  | "rapport"
  | "confusion"
  | "anger";

export type ScorecardMoment = {
  meeting_id: Identifier;
  t_sec: number;
  sentiment: -2 | -1 | 0 | 1 | 2;
  kind: MomentKind;
  note: string | null;
  evidence_quote: string | null;
} & WithId;

export type CoachingComment = {
  meeting_id: Identifier;
  sales_id: Identifier | null;
  t_sec: number | null;
  text: string;
  created_at: string;
} & WithId;

export type Draft = {
  kind: "email" | "doc" | "message" | "proposal";
  to_emails: string[] | null;
  cc_emails: string[] | null;
  subject: string | null;
  body_md: string | null;
  language: string | null;
  meeting_id: Identifier | null;
  task_id: Identifier | null;
  contact_id: Identifier | null;
  status: "draft" | "sent" | "discarded";
  sent_at: string | null;
  sent_message_id: string | null;
  created_at: string;
} & WithId;

/** Only these fields may ever reach the public recap page (PRD 7.6). */
export type RecapContent = {
  brand_name: string;
  call_date: string;
  where_we_are: string[];
  i_will_send: { task_id: Identifier; text: string; due_date: string | null }[];
  need_from_you: {
    task_id: Identifier;
    text: string;
    due_date: string | null;
    done: boolean;
  }[];
  decisions: string[];
  useful_extra: { title: string; body: string; url?: string | null } | null;
  booking_url: string | null;
  suggested_slots: string[];
  show_footer: boolean;
};

export type Recap = {
  meeting_id: Identifier;
  token: string;
  language: string | null;
  content: RecapContent;
  status: "draft" | "sent" | "viewed" | "revoked";
  sent_at: string | null;
  first_viewed_at: string | null;
  view_count: number;
  booking_clicked_at: string | null;
  expires_at: string | null;
  created_at: string;
} & WithId;

export type ProposalAddon = {
  key: string;
  title: string;
  description: string;
  price: number | null;
  selected: boolean;
};

export type Proposal = {
  deal_id: Identifier | null;
  company_id: Identifier | null;
  contact_id: Identifier | null;
  meeting_ids: Identifier[] | null;
  template_key: string | null;
  title: string | null;
  content_md: string | null;
  price: number | null;
  currency: string | null;
  addons: ProposalAddon[] | null;
  token: string | null;
  status: "draft" | "sent" | "viewed" | "accepted" | "declined";
  version: number;
  history: { version: number; content_md: string; saved_at: string }[];
  sent_at: string | null;
  viewed_at: string | null;
  view_count: number;
  accepted_at: string | null;
  section_reads: Record<string, number> | null;
  created_at: string;
} & WithId;

export type MindmapNodeKind =
  | "core"
  | "client"
  | "scope"
  | "decision"
  | "data"
  | "promise"
  | "hesitation"
  | "upsell"
  | "next";

export type MindmapGraph = {
  /** "cols" = the positions were saved from the column layout (T20); other graphs are laid out again */
  layout?: "cols";
  nodes: {
    id: string;
    label: string;
    kind: MindmapNodeKind;
    x?: number;
    y?: number;
  }[];
  edges: { id?: string; from: string; to: string }[];
};

export type Mindmap = {
  meeting_id: Identifier;
  graph: MindmapGraph;
  tldraw_board_url: string | null;
  updated_at: string;
} & WithId;

export type DossierContent = {
  who?: {
    contact_id: Identifier | null;
    name: string;
    role?: string | null;
    company?: string | null;
    introduced_by?: string | null;
    last_met?: string | null;
    strength?: number | null;
    status?: string | null;
  }[];
  since_last_time: {
    text: string;
    source: "wispr" | "gmail" | "note" | "manual";
    meeting_id?: Identifier | null;
  }[];
  last_call_one_liner: string | null;
  decisions: string[];
  bring_this: string[];
  hesitations: string[];
  upsell: string[];
};

export type Dossier = {
  meeting_id: Identifier;
  content: DossierContent;
  prepared_at: string;
  pushed_to_wispr_at: string | null;
} & WithId;

export type BriefLine = {
  text: string;
  source: "meeting" | "email" | "manual" | "calendar";
  link?: string | null;
  meta?: string | null;
};

export type DailyBriefContent = {
  date: string;
  blockers: BriefLine[];
  today: BriefLine[];
  follow_ups: BriefLine[];
  going_cold: BriefLine[];
  wins: BriefLine[];
};

export type WeeklyDigestContent = {
  week_start: string;
  calls: number;
  hours: number;
  top_calls: { meeting_id: Identifier; title: string; score: number }[];
  weakest_call: {
    meeting_id: Identifier;
    title: string;
    score: number;
    tip: string;
  } | null;
  promises: { made: number; kept: number; late: number };
  money: { text: string; meeting_id: Identifier | null }[];
  deals_moved: { deal_id: Identifier; name: string; stage: string }[];
  new_people: { contact_id: Identifier; name: string }[];
  went_cold: { contact_id: Identifier; name: string; days: number }[];
  next_week: { meeting_id: Identifier; title: string; date: string; prep_ready: boolean }[];
};

export type Brief = {
  sales_id: Identifier | null;
  kind: "daily" | "weekly";
  period_start: string;
  content: DailyBriefContent | WeeklyDigestContent;
  sent_at: string | null;
  created_at: string;
} & WithId;

export type AskSource = {
  meeting_id: Identifier;
  meeting_title: string;
  date: string | null;
  ts_sec: number | null;
  quote: string;
};

export type Ask = {
  sales_id: Identifier | null;
  question: string;
  answer_md: string | null;
  sources: AskSource[];
  scope: {
    contact_id?: Identifier;
    company_id?: Identifier;
    folder_id?: Identifier;
    since?: string;
    until?: string;
  };
  created_at: string;
} & WithId;

export type Notification = {
  sales_id: Identifier | null;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
} & WithId;

export type Folder = {
  name: string;
  external_id: string | null;
  color: string | null;
} & WithId;

export type CrmMemoryKind =
  | "speaker_alias"
  | "self_alias"
  | "contact_alias"
  | "company_alias"
  | "title_rule"
  | "type_rule"
  | "note";

/** One thing the CRM learned from a correction (table crm_memory). */
export type CrmMemory = {
  kind: CrmMemoryKind;
  key: string;
  value: Record<string, unknown>;
  source_meeting_id: Identifier | null;
  created_at: string;
} & WithId;

export type SyncRun = {
  started_at: string;
  finished_at: string | null;
  source: string | null;
  meetings_seen: number | null;
  meetings_new: number | null;
  errors: unknown;
  log: string | null;
} & WithId;

export type TeamStats = {
  first_name: string;
  last_name: string;
  avatar: unknown;
  role: string;
  administrator: boolean;
  calls_this_week: number;
  minutes_this_week: number;
  private_meetings: number;
  promises_total: number;
  promises_done: number;
  promises_late: number;
  avg_score: number | null;
  avg_talk_pct: number | null;
} & WithId;

/** One proposed edit from the meeting chat, applied only after a click (T23). */
export type ChatProposal = {
  id: string;
  kind: "remove_participant" | "relabel_speaker" | "set_attendees" | "delete_promise" | "edit_promise" | "split_meeting" | "rerun_analysis";
  label: string;
  args: Record<string, any>;
  status: "pending" | "applied" | "dismissed";
};

export type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  at: string;
  proposals?: ChatProposal[];
};
