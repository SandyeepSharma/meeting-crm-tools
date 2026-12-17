// Wispr CRM defaults layered on Atomic's configuration (PRD 7.17 and 12).
// No asset imports here: this file is also read by node scripts.
import { PRODUCT_NAME } from "../../../../product.config.ts";
import {
  consultantRubric,
  defaultPrivacyKeywords,
  getTemplate,
  importanceLevels,
  relationshipTypes,
} from "./templates.ts";

const consultant = getTemplate("consultant");

export const wisprNoteStatuses = [
  { value: "cold", label: "Cold", color: "#64748b" },
  { value: "warm", label: "Warm", color: "#b7791f" },
  { value: "hot", label: "Hot", color: "#b03a2a" },
  { value: "in-contract", label: "In contract", color: "#3f7f5a" },
];

export const wisprTaskTypes = [
  { value: "none", label: "None" },
  { value: "email", label: "Email" },
  { value: "doc", label: "Document" },
  { value: "proposal", label: "Proposal" },
  { value: "call", label: "Call" },
  { value: "meeting", label: "Meeting" },
  { value: "follow-up", label: "Follow-up" },
  { value: "ship", label: "Ship" },
];

/** Extra settings Wispr CRM keeps in the same configuration row as Atomic's. */
export type CustomFieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "date";
};

export type WisprSettings = {
  industryTemplate: string;
  /** Template custom fields, shown under "More fields" and stored in `custom` jsonb. */
  customFields: CustomFieldDef[];
  /** Tone the recap and follow-up drafts use (from the template). */
  recapTone: string;
  meetingTypes: { value: string; label: string }[];
  importanceLevels: { value: string; label: string }[];
  relationshipTypes: { value: string; label: string }[];
  privacyKeywords: string[];
  neverAutoSend: boolean;
  myLanguage: string;
  clientLanguage: string;
  teamLanguage: string;
  autoSend: { recaps: boolean; followUps: boolean; dailyBrief: boolean; digest: boolean };
  autoAcceptCrmChanges: boolean;
  /** Notes email after each processed client call: review copy to the user first; auto sends to the client (ships OFF). */
  notesEmail: { review: boolean; auto: boolean; clientSending: boolean; template: string };
  bookingUrl: string;
  brandName: string;
  recapFooter: boolean;
  dailyBriefTime: string;
  digestDay: string;
  digestTime: string;
  showcase: boolean;
};

export const defaultWisprSettings: WisprSettings = {
  industryTemplate: "consultant",
  customFields: consultant.customFields,
  recapTone: consultant.recapTone,
  meetingTypes: consultant.meetingTypes,
  importanceLevels,
  relationshipTypes,
  privacyKeywords: defaultPrivacyKeywords,
  neverAutoSend: false,
  myLanguage: "en",
  clientLanguage: "en",
  teamLanguage: "hi",
  autoSend: { recaps: false, followUps: false, dailyBrief: true, digest: true },
  autoAcceptCrmChanges: false,
  notesEmail: { review: true, auto: false, clientSending: false, template: "" },
  bookingUrl: "",
  brandName: "",
  recapFooter: true,
  dailyBriefTime: "08:00",
  digestDay: "sunday",
  digestTime: "18:00",
  showcase: false,
};

export const wisprDefaultConfiguration = {
  rubric: consultantRubric,
  appConfig: {
    title: PRODUCT_NAME,
    currency: "INR",
    companySectors: consultant.companySectors,
    dealStages: consultant.dealStages,
    dealPipelineStatuses: consultant.dealPipelineStatuses,
    dealCategories: consultant.dealCategories,
    noteStatuses: wisprNoteStatuses,
    taskTypes: wisprTaskTypes,
    wispr: defaultWisprSettings,
  },
};
