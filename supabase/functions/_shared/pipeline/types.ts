// Shared types for the meeting pipeline (PRD 10.3).
// Pure TypeScript: runs in Deno (edge functions) and in Node 22 (`node --experimental-strip-types`).
// Keep imports with explicit `.ts` extensions, no enums, no namespaces, no npm: specifiers.

export type ModelTier = "haiku" | "sonnet" | "opus";

export type LlmRequest = {
  model: ModelTier;
  system: string;
  prompt: string;
  /** JSON schema for structured output. When omitted the call returns `{ text }`. */
  schema?: Record<string, unknown>;
  maxTokens?: number;
  /** Free label for logs ("privacy", "extract", ...). */
  label?: string;
  /** Called with the tokens the call used (input includes cached input). Adapters that can report usage call it. */
  onUsage?: (u: { input: number; output: number }) => void;
};

// deno-lint-ignore no-explicit-any
export type Llm = (req: LlmRequest) => Promise<any>;

/** Embeds texts with gte-small (384 dims). */
export type Embed = (texts: string[]) => Promise<number[][]>;

/**
 * Minimal view of a supabase-js client. Both runtimes inject their own client,
 * so the pipeline never imports supabase-js itself.
 */
// deno-lint-ignore no-explicit-any
export type Db = any;

export type PipelineContext = {
  db: Db;
  llm: Llm;
  embed?: Embed;
  /** Local Claude CLI only. Private sessions are analysed with this and never with `llm` (which may be an API key). */
  privateLlm?: Llm;
  /** Public base URL of the CRM app (for recap links). */
  appUrl?: string;
  log?: (msg: string) => void;
  now?: () => Date;
};

export type Segment = {
  speaker: string;
  start_sec: number;
  end_sec: number;
  text: string;
  text_en?: string;
};

export type StepKey =
  | "privacy"
  | "transcript"
  | "promises"
  | "crm"
  | "recap"
  | "scorecard"
  | "map"
  | "chunks";

export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";

export type PipelineStepRow = {
  key: StepKey;
  label: string;
  status: StepStatus;
  started_at?: string;
  finished_at?: string;
  ms?: number;
};

export type PromiseOwnerKind = "self" | "participant" | "third_party" | "team";

export type ExtractedPromise = {
  text: string;
  owner: { kind: PromiseOwnerKind; name: string };
  counterparty: string | null;
  due: { date: string | null; source: "explicit" | "inferred" | "none"; phrase: string | null };
  priority: number;
  type: string;
  evidence_quote: string;
  ts_sec: number | null;
  confidence: number;
};

export type Extraction = {
  meeting_type: string;
  language: string;
  one_liner: string;
  topics: { title: string; ts_sec: number | null; bullets: string[] }[];
  promises: ExtractedPromise[];
  decisions: { text: string; evidence_quote: string; ts_sec: number | null }[];
  people: {
    name: string;
    role: string | null;
    company: string | null;
    present: boolean;
    email: string | null;
    city: string | null;
    phone?: string | null;
    linkedin?: string | null;
    /** client, prospect, partner, peer, vendor, mentor, team or other */
    relationship?: string | null;
    /** One short line on who they are */
    about?: string | null;
  }[];
  relationships: {
    from: string;
    to: string;
    kind: "met_with" | "introduced" | "works_with" | "reports_to" | "referred" | "knows" | "mentioned";
    evidence_quote: string;
  }[];
  companies: { name: string; sector: string | null; size_hint: string | null; description: string | null }[];
  deal: {
    name: string;
    stage: string;
    amount: number | null;
    currency: string | null;
  } | null;
  price_mentions: {
    text: string;
    amount: number | null;
    currency: string | null;
    kind: "floor" | "ask" | "offer" | "budget" | "other";
    ts_sec: number | null;
  }[];
  upsell: {
    title: string;
    rationale: string;
    evidence_quote: string;
    ts_sec: number | null;
    est_value: number | null;
    currency: string | null;
  }[];
  events: { title: string; date: string | null; approximate: boolean }[];
  follow_up: { suggested_date: string | null; reason: string } | null;
  status_signal: { contact: string; suggested: "hot" | "warm" | "cold"; why: string } | null;
  constraints: string[];
  /** First names the model could not tie to one person (T22). Becomes a review item. */
  name_flags?: { said: string; candidates: string[]; note: string }[];
};

export type ScorecardOutput = {
  dims: { key: string; score: number; why: string }[];
  moments: {
    t_sec: number;
    sentiment: number;
    kind: "interest" | "hesitation" | "objection" | "pricing" | "commitment" | "rapport" | "confusion" | "anger";
    note: string;
    evidence_quote: string;
  }[];
  hesitations: string[];
  coaching: string[];
  reflection_question: string;
  next_step_locked: boolean;
  next_step_date: string | null;
  price_discussed: boolean;
};

export type TalkRow = {
  speaker: string;
  contact_id?: number | null;
  sales_id?: number | null;
  is_self: boolean;
  pct: number;
  seconds: number;
  words: number;
  questions: number;
  longest_monologue_sec: number;
  filler_per_min: number;
};
