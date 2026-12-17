// Markdown for Ask answers (PRD 7.12): marked + DOMPurify, with citation markers
// `[m:<meeting_id>@<ts_sec>]` (PRD 10.5) turned into small numbered links to the moment.
import DOMPurify from "dompurify";
import { Marked } from "marked";
import type { AskSource } from "../types";
import { formatSeconds } from "../shared/dates";

const md = new Marked({ breaks: true, gfm: true });

export const CITE_RE = /\[m:(\d+)@(\d+)\]/g;

/** Index of the source a citation points at, or -1. */
const sourceIndex = (sources: AskSource[], mid: string, sec: string) =>
  sources.findIndex(
    (s) => String(s.meeting_id) === mid && String(s.ts_sec ?? 0) === sec,
  );

export function renderAnswerHtml(answer: string, sources: AskSource[]) {
  const withLinks = answer.replace(CITE_RE, (_m, mid: string, sec: string) => {
    const i = sourceIndex(sources, mid, sec);
    const n = i >= 0 ? i + 1 : "";
    const title = i >= 0 ? sources[i].meeting_title : "Source";
    return ` <a class="ask-cite" href="#/meetings/${mid}/show?tab=transcript&t=${sec}" title="${title.replace(/"/g, "'")} at ${formatSeconds(Number(sec))}">${n || "src"}</a>`;
  });
  return DOMPurify.sanitize(md.parse(withLinks) as string);
}

/** Citations removed, for the typing reveal and for plain text copies. */
export const stripCitations = (text: string) =>
  text.replace(CITE_RE, "").replace(/\s+([.,;:])/g, "$1").trim();

/** Citations written as "(Meeting title, 12:30)", for notes and tasks saved from an answer. */
export const citationsAsText = (text: string, sources: AskSource[]) =>
  text.replace(CITE_RE, (_m, mid: string, sec: string) => {
    const i = sourceIndex(sources, mid, sec);
    return i >= 0
      ? ` (${sources[i].meeting_title}, ${formatSeconds(Number(sec))})`
      : "";
  });

/** First non-empty line: the direct answer. */
export function splitAnswer(answer: string) {
  const lines = answer.split("\n");
  const i = lines.findIndex((l) => l.trim().length > 0);
  if (i < 0) return { first: "", rest: "" };
  return {
    first: lines[i].replace(/^#+\s*/, ""),
    rest: lines.slice(i + 1).join("\n").trim(),
  };
}
