import type { Identifier, RaRecord } from "ra-core";
import type { ComponentType } from "react";

import type {
  COMPANY_CREATED,
  CONTACT_CREATED,
  CONTACT_NOTE_CREATED,
  DEAL_CREATED,
  DEAL_NOTE_CREATED,
} from "./consts";

export type SignUpData = {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
};

export type SalesFormData = {
  avatar?: string;
  email: string;
  secondary_emails?: string[];
  password?: string;
  first_name: string;
  last_name: string;
  administrator: boolean;
  disabled: boolean;
  /** Team members added by an admin: no invitation mail, the admin sets the password. */
  no_invite?: boolean;
  role?: "admin" | "member" | "viewer";
};

export type Sale = {
  first_name: string;
  last_name: string;
  administrator: boolean;
  avatar?: RAFile;
  disabled?: boolean;
  user_id: string;

  /**
   * This is a copy of the user's email, to make it easier to handle by react admin
   * DO NOT UPDATE this field directly, it should be updated by the backend
   */
  email: string;

  secondary_emails?: string[];

  role?: "owner" | "admin" | "member" | "viewer";
  timezone?: string;
  language?: string;
  booking_url?: string | null;
  signature?: string | null;
  wispr_account_name?: string | null;

  /**
   * This is used by the fake rest provider to store the password
   * DO NOT USE this field in your code besides the fake rest provider
   * @deprecated
   */
  password?: string;
} & Pick<RaRecord, "id">;

export type Company = {
  name: string;
  logo: RAFile;
  sector: string;
  size: 1 | 10 | 50 | 250 | 500;
  linkedin_url: string;
  website: string;
  phone_number: string;
  address: string;
  zipcode: string;
  city: string;
  state_abbr: string;
  sales_id?: Identifier;
  created_at: string;
  description: string;
  revenue: string;
  tax_identifier: string;
  country: string;
  context_links?: string[];
  nb_contacts?: number;
  nb_deals?: number;
  priority?: "ideal" | "high" | "medium" | "low" | null;
  source?: string[] | null;
  funding_stage?: string | null;
  stage_entered_at?: string | null;
  custom?: Record<string, unknown>;
  nb_meetings?: number;
  last_meeting_at?: string | null;
  people_talked_to?: number;
  late_count?: number;
  met_by_sales_ids?: Identifier[] | null;
  days_in_pipeline?: number;
} & Pick<RaRecord, "id">;

export type EmailAndType = {
  email: string;
  type: "Work" | "Home" | "Other";
};

export type PhoneNumberAndType = {
  number: string;
  type: "Work" | "Home" | "Other";
};

export type Contact = {
  first_name: string;
  last_name: string;
  title: string;
  company_id?: Identifier | null;
  email_jsonb: EmailAndType[];
  avatar?: Partial<RAFile>;
  linkedin_url?: string | null;
  first_seen: string;
  last_seen: string;
  has_newsletter: boolean;
  tags: number[];
  gender: string;
  sales_id?: Identifier;
  status: string;
  background: string;
  phone_jsonb: PhoneNumberAndType[];
  nb_tasks?: number;
  company_name?: string;
  importance?: string | null;
  relationship_type?: string | null;
  relation_note?: string | null;
  first_contact_date?: string | null;
  last_follow_up?: string | null;
  next_follow_up?: string | null;
  network_strength?: number | null;
  introduced_by_contact_id?: Identifier | null;
  language?: string | null;
  city?: string | null;
  custom?: Record<string, unknown>;
  ai_summary?: string | null;
  ai_summary_updated_at?: string | null;
  nb_meetings?: number;
  last_meeting_at?: string | null;
  open_i_owe?: number;
  open_they_owe?: number;
  late_count?: number;
  met_by_sales_ids?: Identifier[] | null;
  /** met = was on a call, mentioned = only talked about on calls */
  source?: "met" | "mentioned";
  mentioned_in?: Identifier[] | null;
  /** Why the next follow-up is planned, and the call it came from (T29). */
  next_follow_up_note?: string | null;
  next_follow_up_meeting_id?: Identifier | null;
  /** Archived by hand. `is_archived` also covers people whose calls are all archived (computed in the view). */
  archived_at?: string | null;
  is_archived?: boolean;
  /** Calls they appear in, newest first (view column). */
  met_in?: { id: Identifier; title: string; started_at: string | null; kind: "met" | "mentioned"; archived: boolean }[] | null;
} & Pick<RaRecord, "id">;

export type ContactNote = {
  contact_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  status: string;
  attachments?: AttachmentNote[];
} & Pick<RaRecord, "id">;

export type Deal = {
  name: string;
  company_id: Identifier;
  contact_ids: Identifier[];
  categories: string[];
  stage: string;
  description: string;
  amount: number;
  created_at: string;
  updated_at: string;
  archived_at?: string;
  expected_closing_date: string | null;
  sales_id: Identifier;
  index: number;
  source_meeting_id?: Identifier | null;
  stage_entered_at?: string | null;
  price_floor?: number | null;
  currency?: string | null;
  auto_created?: boolean;
} & Pick<RaRecord, "id">;

export type DealNote = {
  deal_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  attachments?: AttachmentNote[];

  // This is defined for compatibility with `ContactNote`
  status?: undefined;
} & Pick<RaRecord, "id">;

export type Tag = {
  id: number;
  name: string;
  color: string;
};

export type TaskDirection = "i_owe" | "they_owe" | "team" | "internal";
export type TaskStatus =
  "open" | "ready_for_review" | "done" | "dropped" | "snoozed";

/** A task is a promise in the two-way ledger (PRD 7.3, 9.2). */
export type Task = {
  contact_id: Identifier | null;
  type: string;
  text: string;
  due_date: string | null;
  done_date?: string | null;
  sales_id?: Identifier;
  created_at?: string;
  company_id?: Identifier | null;
  deal_id?: Identifier | null;
  meeting_id?: Identifier | null;
  direction?: TaskDirection;
  owner_sales_id?: Identifier | null;
  owner_contact_id?: Identifier | null;
  priority?: 1 | 2 | 3;
  status?: TaskStatus;
  snoozed_until?: string | null;
  due_source?: "explicit" | "inferred" | "none" | null;
  evidence_quote?: string | null;
  evidence_ts_sec?: number | null;
  confidence?: number | null;
  created_by?: "ai" | "user";
  edited?: boolean;
  draft_id?: Identifier | null;
  last_nudged_at?: string | null;
  updated_at?: string;
} & Pick<RaRecord, "id">;

/** Row of the promise_ledger view: a task plus joined names and days late. */
export type PromiseRow = Task & {
  meeting_title?: string | null;
  meeting_started_at?: string | null;
  contact_name?: string | null;
  owner_contact_name?: string | null;
  company_name?: string | null;
  days_late: number;
};

export type ActivityCompanyCreated = {
  type: typeof COMPANY_CREATED;
  company_id: Identifier;
  company: Company;
  sales_id: Identifier;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactCreated = {
  type: typeof CONTACT_CREATED;
  company_id: Identifier;
  sales_id?: Identifier;
  contact: Contact;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactNoteCreated = {
  type: typeof CONTACT_NOTE_CREATED;
  sales_id?: Identifier;
  contactNote: ContactNote;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityDealCreated = {
  type: typeof DEAL_CREATED;
  company_id: Identifier;
  sales_id?: Identifier;
  deal: Deal;
  date: string;
};

export type ActivityDealNoteCreated = {
  type: typeof DEAL_NOTE_CREATED;
  sales_id?: Identifier;
  dealNote: DealNote;
  date: string;
};

export type Activity = RaRecord &
  (
    | ActivityCompanyCreated
    | ActivityContactCreated
    | ActivityContactNoteCreated
    | ActivityDealCreated
    | ActivityDealNoteCreated
  );

export interface RAFile {
  src: string;
  title: string;
  path?: string;
  rawFile: File;
  type?: string;
}

export type AttachmentNote = RAFile;

export interface LabeledValue {
  value: string;
  label: string;
}

export interface DealStage extends LabeledValue {
  /** Hidden from the deals board (still editable in Settings). */
  hidden?: boolean;
}

export interface NoteStatus extends LabeledValue {
  color: string;
}

export interface ContactGender {
  value: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export * from "./wispr/types";

export type SearchResourceName =
  "companies" | "contacts" | "deals" | "tasks" | "contact_notes" | "deal_notes";

export type SearchResult = {
  resource: SearchResourceName;
  record_id: Identifier;
  title: string | null;
  subtitle: string | null;
  contact_id: Identifier | null;
  deal_id: Identifier | null;
  date: string | null;
  /** The searched fields, to show and highlight where the query matched. */
  content: string | null;
};
