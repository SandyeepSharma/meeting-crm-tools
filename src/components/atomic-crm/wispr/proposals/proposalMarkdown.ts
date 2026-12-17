// Proposal markdown helpers shared by the editor preview and the public page (PRD 7.7).
import DOMPurify from "dompurify";
import { Marked } from "marked";

import type { ProposalAddon } from "../types";

const md = new Marked({ gfm: true, breaks: false });

export const PROPOSAL_SECTIONS = [
  "Goal",
  "Scope",
  "What we need from you",
  "Timeline",
  "Price",
  "Optional add-ons",
  "Next step",
] as const;

export const renderMarkdown = (text: string) =>
  DOMPurify.sanitize(md.parse(text ?? "") as string);

export type ProposalSection = { title: string; slug: string; body: string };

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Splits on `## ` headings. Text before the first heading becomes an untitled intro. */
export const splitSections = (text: string): ProposalSection[] => {
  const out: ProposalSection[] = [];
  let current: ProposalSection | null = null;
  const intro: string[] = [];
  for (const line of (text ?? "").split("\n")) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) {
      if (current) out.push(current);
      current = { title: h[1], slug: slugify(h[1]), body: "" };
    } else if (current) {
      current.body += `${line}\n`;
    } else {
      intro.push(line);
    }
  }
  if (current) out.push(current);
  const introText = intro.join("\n").trim();
  return introText ? [{ title: "", slug: "intro", body: introText }, ...out] : out;
};

/** Which of the seven standard sections exist, matched loosely by heading start. */
export const sectionCoverage = (text: string) => {
  const titles = splitSections(text).map((s) => s.title.toLowerCase());
  return PROPOSAL_SECTIONS.map((name) => ({
    name,
    present: titles.some((t) => t.startsWith(name.toLowerCase())),
  }));
};

export const addonsTotal = (base: number | null, addons: ProposalAddon[] | null) => {
  const selected = (addons ?? []).filter((a) => a.selected);
  const unpriced = selected.some((a) => a.price == null);
  const sum = selected.reduce((n, a) => n + (a.price ?? 0), base ?? 0);
  return { total: base == null && !selected.some((a) => a.price != null) ? null : sum, unpriced };
};

const URL_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 32 url-safe chars (192 bits), the same shape the edge functions accept. */
export const generateToken = (length = 32) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => URL_SAFE[b & 63]).join("");
};
