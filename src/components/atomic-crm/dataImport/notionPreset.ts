// "Notion Apply" import preset (PRD 9.4): maps CSV exports of the user's Notion People and Company
// databases onto the columns the contact and company importers read. Pure, so it is unit tested.
import type { ImportCell, ImportRow } from "./types";

const text = (cell: ImportCell | undefined): string | undefined => {
  if (cell == null) return undefined;
  const t = String(cell).trim();
  return t === "" ? undefined : t;
};

/** Case and spacing tolerant column lookup ("T Next when", "t next when", "T  Next When"). */
export const pick = (row: ImportRow, ...names: string[]): string | undefined => {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const keys = Object.keys(row);
  for (const name of names) {
    const key = keys.find((k) => norm(k) === norm(name));
    const value = key ? text(row[key]) : undefined;
    if (value !== undefined) return value;
  }
  return undefined;
};

/** Notion relation cells look like "Annapurna (https://www.notion.so/Annapurna-1a2b...)"; keep the names. */
export const stripNotionLinks = (value: string | undefined) =>
  value
    ?.split(/,(?![^(]*\))/)
    .map((part) => part.replace(/\s*\(https?:\/\/[^)]*\)\s*/g, "").trim())
    .filter(Boolean) ?? [];

const months: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Notion exports dates as "November 24, 2026", "Nov 24, 2026 10:30 AM", "2026/11/24",
 * "2026-11-24", or a range "November 24, 2026 → December 1, 2026" (we keep the start).
 * Returns YYYY-MM-DD without going through the local timezone.
 */
export const parseNotionDate = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  const first = value.split(/→|->/)[0].trim();
  let m = first.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = first.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && months[m[1].slice(0, 3).toLowerCase()])
    return `${m[3]}-${pad(months[m[1].slice(0, 3).toLowerCase()])}-${pad(+m[2])}`;
  m = first.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/);
  if (m && months[m[2].slice(0, 3).toLowerCase()])
    return `${m[3]}-${pad(months[m[2].slice(0, 3).toLowerCase()])}-${pad(+m[1])}`;
  m = first.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${pad(+m[1])}-${pad(+m[2])}`; // Notion's US export order
  return undefined;
};

/** Importance select: Chills, Attention, Urgent → low, attention, urgent. */
export const mapImportance = (value: string | undefined) => {
  const v = value?.toLowerCase() ?? "";
  if (!v) return undefined;
  if (v.includes("urgent")) return "urgent";
  if (v.includes("attention")) return "attention";
  if (v.includes("chill") || v.includes("low")) return "low";
  return undefined;
};

/** Company "Priority level": IDEAL, High, Medium, Low → companies.priority. */
export const mapPriorityLevel = (value: string | undefined) => {
  const v = value?.toLowerCase().trim();
  return v && ["ideal", "high", "medium", "low"].includes(v) ? v : undefined;
};

/** Application source multi-select → companies.source values. */
export const mapSources = (value: string | undefined) =>
  (value?.split(",") ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) =>
      s.includes("form") || s.includes("portal")
        ? "form"
        : s.includes("mail")
          ? "mail"
          : s.includes("refer")
            ? "referral"
            : s.includes("event")
              ? "event"
              : s.includes("inbound")
                ? "inbound"
                : "outbound",
    )
    .filter((s, i, all) => all.indexOf(s) === i);

export const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/^\d+\.\s*/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const splitName = (name: string | undefined) => {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") };
};

/** "1 to 5", "3", "Done" → a starting conversation count. */
const conversationCount = (value: string | undefined) => {
  const n = value?.match(/\d+/g);
  return n ? Number(n[n.length - 1]) : undefined;
};

/**
 * One Notion People row → a row the contact importer reads (its own column names plus the
 * Wispr columns). Status goes to custom.outreach_status (PRD 9.4).
 */
export const mapNotionPerson = (row: ImportRow): ImportRow => {
  const { first_name, last_name } = splitName(pick(row, "Name"));
  const custom: Record<string, unknown> = {};
  const status = pick(row, "Status");
  if (status) custom.outreach_status = status;
  const convos = conversationCount(pick(row, "No of convo", "No of convos"));
  if (convos !== undefined) custom.imported_conversations = convos;
  return {
    first_name,
    last_name,
    title: pick(row, "Job / Role", "Job", "Role") ?? null,
    company: stripNotionLinks(pick(row, "Company"))[0] ?? null,
    email_work: pick(row, "Email") ?? null,
    phone_work: pick(row, "Phone") ?? null,
    linkedin_url: pick(row, "LinkedIn", "Linkedin") ?? null,
    importance: mapImportance(pick(row, "Importance")) ?? null,
    first_contact_date: parseNotionDate(pick(row, "First Contact Date")) ?? null,
    last_follow_up: parseNotionDate(pick(row, "Last Follow-up", "Last Followup")) ?? null,
    next_follow_up: parseNotionDate(pick(row, "T Next when", "Next when")) ?? null,
    relation_note: pick(row, "Relation with me") ?? null,
    note: pick(row, "Notes", "Note") ?? null,
    custom: JSON.stringify(custom),
  };
};

export type NotionCompanyMapping = {
  company: ImportRow;
  deal: {
    name: string;
    stage: string;
    category?: string;
    amount?: number;
    created_at?: string;
  } | null;
};

/** One Notion Company row → a company row plus, when it has a Deal stage, a deal. */
export const mapNotionCompany = (row: ImportRow): NotionCompanyMapping => {
  const name = pick(row, "Company Name", "Name") ?? "";
  const custom: Record<string, unknown> = {};
  const urgency = pick(row, "Priority");
  if (urgency) custom.urgency = mapImportance(urgency) ?? urgency;
  const jobTitle = pick(row, "Job title", "Job Title");
  if (jobTitle) custom.job_title = jobTitle;
  const sources = mapSources(pick(row, "Application source"));
  if (sources.length) custom.application_source = pick(row, "Application source");
  const ctcText = pick(row, "CTC");
  const ctc = ctcText ? Number(ctcText.replace(/[^0-9.]/g, "")) : undefined;
  if (ctc) custom.ctc = ctc;
  const stage = pick(row, "Deal stage", "Deal Stage");
  const stageEntered = parseNotionDate(pick(row, "Stage entered", "Last edited time"));
  const applied = parseNotionDate(pick(row, "Date Applied", "Created time"));
  return {
    company: {
      name,
      website: pick(row, "Link", "Website") ?? null,
      description: pick(row, "Note", "Notes") ?? null,
      priority: mapPriorityLevel(pick(row, "Priority level", "Priority Level")) ?? null,
      funding_stage: pick(row, "Funding State", "Funding stage") ?? null,
      source: sources.join(",") || null,
      stage_entered_at: stageEntered ?? null,
      custom: JSON.stringify(custom),
    },
    deal: stage
      ? {
          name: jobTitle ? `${name}: ${jobTitle}` : `${name} application`,
          stage: slug(stage),
          category: jobTitle ? slug(jobTitle) : undefined,
          amount: ctc || undefined,
          created_at: applied,
        }
      : null,
  };
};

/** True when a parsed CSV looks like a Notion People or Company export. */
export const looksLikeNotion = (headers: string[]) => {
  const h = headers.map((x) => x.toLowerCase());
  return h.some((x) =>
    ["t next when", "relation with me", "no of convo", "company name", "deal stage", "funding state"].includes(x),
  );
};
