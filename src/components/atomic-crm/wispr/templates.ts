// Industry templates (PRD section 12). A template sets statuses, stages, meeting types,
// rubric focus and custom fields. Stored in the app configuration, editable in Settings.

export type Option = { value: string; label: string };

export type RubricCriterion = {
  key: string;
  label: string;
  description: string;
  weight: number;
  scale: 10;
};

export type IndustryTemplate = {
  key: string;
  label: string;
  dealStages: Option[];
  dealPipelineStatuses: string[];
  dealCategories: Option[];
  meetingTypes: Option[];
  companySectors: Option[];
  rubric: RubricCriterion[];
  customFields: { key: string; label: string; type: "text" | "number" | "date" }[];
  proposalTemplates: Option[];
  defaultPrivate?: boolean;
  recapTone: string;
};

const crit = (
  key: string,
  label: string,
  description: string,
  weight = 0.2,
): RubricCriterion => ({ key, label, description, weight, scale: 10 });

const opts = (labels: string[]): Option[] =>
  labels.map((label) => ({
    value: label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, ""),
    label,
  }));

export const consultantRubric: RubricCriterion[] = [
  crit("discovery", "Discovery", "Did you learn their goals, constraints and context?"),
  crit("next_steps", "Next steps", "Did the call end with a dated, owned next step?"),
  crit("pricing", "Pricing", "Did money come up: budget, floor, range or price?"),
  crit("rapport", "Rapport", "Was the tone warm, with real listening?"),
  crit("interest", "Client interest", "How interested did the other side sound?"),
];

export const industryTemplates: IndustryTemplate[] = [
  {
    key: "consultant",
    label: "Consultant / agency",
    dealStages: opts([
      "Lead",
      "Discovery",
      "Proposal owed",
      "Proposal sent",
      "Negotiating",
      "Won",
      "Lost",
      "On hold",
      "Discarded",
    ]),
    dealPipelineStatuses: ["won"],
    dealCategories: opts([
      "Build project",
      "Brand deal",
      "Retainer",
      "Coaching",
      "Other",
    ]),
    meetingTypes: opts([
      "Client call",
      "Partner sync",
      "Brand deal",
      "Coaching",
      "User research",
      "Internal",
      "Personal",
    ]),
    companySectors: opts([
      "Real estate",
      "AI",
      "Media",
      "Healthcare",
      "Education",
      "Incubator",
      "Manufacturing",
      "Retail",
      "Finance",
      "Other",
    ]),
    rubric: consultantRubric,
    customFields: [
      { key: "retainer_value", label: "Retainer value", type: "number" },
      { key: "scope_phase", label: "Scope phase", type: "text" },
    ],
    proposalTemplates: opts([
      "Build project",
      "Brand deal",
      "Retainer",
      "Coaching",
    ]),
    recapTone: "Warm, direct, plain English",
  },
  {
    key: "creator",
    label: "Creator / brand deals",
    dealStages: opts([
      "Inbound",
      "Brief received",
      "Quoted",
      "Negotiating",
      "Contracted",
      "Live",
      "Paid",
      "Lost",
    ]),
    dealPipelineStatuses: ["paid"],
    dealCategories: opts(["Reel", "Long-form video", "Story", "Bundle", "Other"]),
    meetingTypes: opts(["Brand call", "Agency call", "Collab", "Personal"]),
    companySectors: opts(["AI", "Fintech", "D2C", "Media", "Other"]),
    rubric: [
      crit("rate_held", "Rate held", "Did you hold your rate or floor?"),
      crit("deliverables", "Deliverables clear", "Are deliverables and counts written down?"),
      crit("timeline", "Timeline", "Are dates for draft, approval and live agreed?"),
      crit("usage_rights", "Usage rights", "Did usage rights and duration come up?"),
      crit("interest", "Brand interest", "How keen did the brand sound?"),
    ],
    customFields: [
      { key: "rate_per_reel", label: "Rate per reel", type: "number" },
      { key: "cpv", label: "CPV / CPM", type: "text" },
      { key: "deliverables", label: "Deliverables", type: "text" },
      { key: "usage_rights", label: "Usage rights", type: "text" },
    ],
    proposalTemplates: opts(["Brand deal"]),
    recapTone: "Friendly and crisp",
  },
  {
    key: "sales",
    label: "Sales team",
    dealStages: opts([
      "Lead",
      "Qualified",
      "Demo",
      "Proposal",
      "Negotiation",
      "Closed won",
      "Closed lost",
    ]),
    dealPipelineStatuses: ["closed-won"],
    dealCategories: opts(["New business", "Expansion", "Renewal"]),
    meetingTypes: opts(["Discovery", "Demo", "Negotiation", "Check-in", "Internal"]),
    companySectors: opts(["SaaS", "Finance", "Healthcare", "Retail", "Other"]),
    rubric: [
      crit("discovery", "Discovery", "Pain, impact, budget, authority, timeline."),
      crit("objections", "Objection handling", "Were objections explored and answered?"),
      crit("next_steps", "Next steps", "Dated next step with owner."),
      crit("talk_ratio", "Talk ratio", "Close to 43:57 you to them."),
      crit("interest", "Buyer interest", "How engaged was the buyer?"),
    ],
    customFields: [
      { key: "seats", label: "Seats", type: "number" },
      { key: "arr", label: "ARR", type: "number" },
      { key: "competitor", label: "Competitor", type: "text" },
    ],
    proposalTemplates: opts(["Retainer", "Build project"]),
    recapTone: "Professional and concise",
  },
  {
    key: "real_estate",
    label: "Real estate broker",
    dealStages: opts([
      "New lead",
      "Requirement captured",
      "Shortlist sent",
      "Site visit",
      "Negotiation",
      "Booked",
      "Lost",
    ]),
    dealPipelineStatuses: ["booked"],
    dealCategories: opts(["Buy", "Rent", "Commercial"]),
    meetingTypes: opts(["Buyer call", "Seller call", "Site visit", "Internal"]),
    companySectors: opts(["Residential", "Commercial", "Developer", "Other"]),
    rubric: [
      crit("requirement", "Requirement capture", "Budget, BHK, location, timeline.", 0.3),
      crit("shortlist", "Shortlist quality", "Did options match the requirement?", 0.25),
      crit("visit", "Visit booked", "Was a site visit booked with a date?", 0.25),
      crit("rapport", "Rapport", "Trust and tone.", 0.2),
    ],
    customFields: [
      { key: "budget", label: "Budget", type: "number" },
      { key: "bhk", label: "BHK", type: "text" },
      { key: "location", label: "Location", type: "text" },
      { key: "buy_rent", label: "Buy or rent", type: "text" },
      { key: "zone", label: "Zone", type: "text" },
    ],
    proposalTemplates: opts(["Real estate listing"]),
    recapTone: "Helpful and precise",
  },
  {
    key: "clinic",
    label: "Doctor / clinic",
    dealStages: opts(["New patient", "Consulted", "Follow-up due", "Ongoing", "Closed"]),
    dealPipelineStatuses: ["closed"],
    dealCategories: opts(["Consultation", "Procedure", "Package"]),
    meetingTypes: opts(["Consultation", "Follow-up", "Staff huddle"]),
    companySectors: opts(["Hospital", "Clinic", "Lab", "Other"]),
    rubric: [
      crit("clarity", "Clarity", "Was the plan explained simply?", 0.35),
      crit("empathy", "Empathy", "Did the patient feel heard?", 0.35),
      crit("follow_up", "Follow-up set", "Is the next visit dated?", 0.3),
    ],
    customFields: [
      { key: "condition_category", label: "Condition category", type: "text" },
      { key: "next_visit", label: "Next visit", type: "date" },
    ],
    proposalTemplates: [],
    defaultPrivate: true,
    recapTone: "Calm and caring",
  },
  {
    key: "school",
    label: "School / institute",
    dealStages: opts(["Inquiry", "Visit", "Application", "Admitted", "Lost"]),
    dealPipelineStatuses: ["admitted"],
    dealCategories: opts(["Admission", "Program", "Event"]),
    meetingTypes: opts(["Parent call", "Staff meeting", "Internal"]),
    companySectors: opts(["Pre-school", "School", "Coaching", "Other"]),
    rubric: [
      crit("response_time", "Response time", "Was the inquiry handled quickly?", 0.5),
      crit("clarity", "Clarity", "Were fees, dates and next steps clear?", 0.5),
    ],
    customFields: [
      { key: "child_age", label: "Child age", type: "number" },
      { key: "class", label: "Class", type: "text" },
      { key: "fee_status", label: "Fee status", type: "text" },
    ],
    proposalTemplates: [],
    recapTone: "Warm and reassuring",
  },
  {
    key: "job_hunting",
    label: "Job hunting / outreach",
    dealStages: opts([
      "Target list",
      "Research pending",
      "Email them",
      "Apply",
      "Application sent",
      "Connection in company",
      "Recruiter yet to see",
      "Follow-up sent",
      "Interviews",
      "Out of picture",
      "On hold",
    ]),
    dealPipelineStatuses: ["interviews"],
    dealCategories: opts(["Product", "Growth", "Engineering", "Content", "Other"]),
    meetingTypes: opts(["Recruiter call", "Coffee chat", "Interview", "Personal"]),
    companySectors: opts(["AI", "SaaS", "Fintech", "Consumer", "Other"]),
    rubric: [
      crit("story", "Story clarity", "Was your story crisp and relevant?", 0.35),
      crit("asks", "Asks made", "Did you ask for a referral or next step?", 0.35),
      crit("next_step", "Next step", "Is the next step dated?", 0.3),
    ],
    customFields: [
      { key: "ctc", label: "CTC", type: "number" },
      { key: "outreach_status", label: "Outreach status", type: "text" },
      { key: "application_source", label: "Application source", type: "text" },
      { key: "job_title", label: "Job title", type: "text" },
    ],
    proposalTemplates: opts(["Job offer negotiation"]),
    recapTone: "Polite and grateful",
  },
];

export const getTemplate = (key?: string) =>
  industryTemplates.find((t) => t.key === key) ?? industryTemplates[0];

export const importanceLevels: Option[] = [
  { value: "low", label: "Chills" },
  { value: "attention", label: "Attention" },
  { value: "urgent", label: "Urgent" },
];

export const relationshipTypes: Option[] = opts([
  "Client",
  "Partner",
  "Prospect",
  "Peer",
  "Vendor",
  "Mentor",
  "Team",
  "Other",
]);

export const defaultPrivacyKeywords = [
  "therapy",
  "therapist",
  "counselling",
  "couple",
  "doctor appointment",
  "family",
];
