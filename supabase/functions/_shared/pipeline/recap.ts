// Recap page draft (allowlisted RecapContent, PRD 7.6) and the follow-up email draft (PRD 7.5.6).
import type { PipelineContext } from "./types.ts";
import { RECAP_SCHEMA, RECAP_SYSTEM, recapPrompt } from "../prompts/pipeline.ts";
import { generateToken, localDate, must, noEmDash } from "./util.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

/** Recap items are read by the client but written by me, so "You will send" becomes "I will send". */
export function firstPerson(text: string): string {
  return text
    .replace(/^\s*you(?:'ll| will)\b/i, "I will")
    .replace(/^\s*you(?:'re| are) (?:going to|to)\b/i, "I am going to");
}

export type RecapDraft = {
  where_we_are: string[];
  useful_extra: { title: string; body: string } | null;
  email_subject: string;
  email_body_md: string;
};

/** The facts the recap part of the combined call needs (the standalone recap call gets them through recapPrompt). */
export function recapSetup(input: { owner: Row; clients: string[]; clientLanguage: string; hasBookingLink: boolean }): string {
  return [
    `User (sender): ${`${input.owner.first_name} ${input.owner.last_name ?? ""}`.trim()}`,
    `Booking link: ${input.hasBookingLink ? "yes, use {{booking_link}}" : "none, do not mention booking or scheduling links"}`,
    `Client: ${input.clients.join(", ") || "the client"}`,
    `Client language: ${input.clientLanguage}`,
    "Write the recap and email from the promises (yours and theirs) and decisions you extracted.",
  ].join("\n");
}

export const shortDate = (iso: string | null, tz: string) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(iso)) : "";

export type RecapContent = {
  brand_name: string;
  call_date: string;
  where_we_are: string[];
  i_will_send: { task_id: number; text: string; due_date: string | null }[];
  need_from_you: { task_id: number; text: string; due_date: string | null; done: boolean }[];
  decisions: string[];
  useful_extra: { title: string; body: string; url: string | null } | null;
  booking_url: string | null;
  suggested_slots: string[];
  show_footer: boolean;
};

/** Copy only allowlisted fields, so nothing internal can leak onto the public page. */
export function allowlistRecap(c: Row): RecapContent {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    brand_name: s(c?.brand_name),
    call_date: s(c?.call_date),
    where_we_are: arr(c?.where_we_are).map(s).filter(Boolean).slice(0, 5),
    i_will_send: arr(c?.i_will_send).map((x: Row) => ({ task_id: Number(x?.task_id), text: firstPerson(s(x?.text)), due_date: x?.due_date ? s(x.due_date).slice(0, 10) : null })),
    need_from_you: arr(c?.need_from_you).map((x: Row) => ({
      task_id: Number(x?.task_id),
      text: s(x?.text),
      due_date: x?.due_date ? s(x.due_date).slice(0, 10) : null,
      done: !!x?.done,
    })),
    decisions: arr(c?.decisions).map(s).filter(Boolean),
    useful_extra: c?.useful_extra && s(c.useful_extra.title)
      ? { title: s(c.useful_extra.title), body: s(c.useful_extra.body), url: c.useful_extra.url ? s(c.useful_extra.url) : null }
      : null,
    booking_url: c?.booking_url ? s(c.booking_url) : null,
    suggested_slots: arr(c?.suggested_slots).map(s).filter(Boolean).slice(0, 3),
    show_footer: c?.show_footer !== false,
  };
}

export async function draftRecapAndEmail(
  ctx: PipelineContext,
  meetingId: number,
  input: {
    oneLiner: string;
    topics: { title: string; bullets: string[] }[];
    constraints: string[];
    mainContactId: number | null;
    /** Recap text already written by the combined pipeline call. Without it a separate model call writes it. */
    draft?: RecapDraft;
  },
): Promise<{ recap_id: number; token: string; draft_id: number }> {
  const { db, llm } = ctx;
  const meeting: Row = must(await db.from("meetings").select("id, title, started_at, owner_sales_id").eq("id", meetingId).single(), "load meeting");
  const config: Row = (must(await db.from("configuration").select("config").limit(1), "load config")?.[0]?.config) ?? {};
  const wispr: Row = config.wispr ?? {};
  const owner: Row = must(
    await db.from("sales").select("id, first_name, last_name, timezone, booking_url").eq("id", meeting.owner_sales_id).single(),
    "load owner",
  );
  const tz = owner.timezone || "Asia/Kolkata";
  const participants: Row[] = must(await db.from("meeting_participants").select("*").eq("meeting_id", meetingId), "load participants") ?? [];
  const tasks: Row[] = must(
    await db.from("tasks").select("id, text, due_date, direction, status").eq("meeting_id", meetingId).order("id"),
    "load tasks",
  ) ?? [];
  const iOwe = tasks.filter((t) => t.direction === "i_owe" && t.status !== "dropped");
  const theyOwe = tasks.filter((t) => t.direction === "they_owe" && t.status !== "dropped");
  const decisions: Row[] = must(await db.from("meeting_decisions").select("text").eq("meeting_id", meetingId).order("id"), "load decisions") ?? [];
  const clients = participants.filter((p) => p.role !== "self" && p.sales_id == null);
  const clientLanguage = wispr.clientLanguage || "en";
  const bookingUrl: string | null = owner.booking_url || wispr.bookingUrl || null;
  const due = (t: Row) => (t.due_date ? ` (by ${String(t.due_date).slice(0, 10)})` : "");

  const res: RecapDraft = input.draft ?? noEmDash(
    await llm({
      model: "sonnet",
      label: "recap",
      system: RECAP_SYSTEM,
      prompt: recapPrompt({
        userName: `${owner.first_name} ${owner.last_name ?? ""}`.trim(),
        clientNames: clients.map((c) => c.display_name),
        clientLanguage,
        meetingTitle: meeting.title,
        meetingDateLocal: localDate(meeting.started_at, tz),
        oneLiner: input.oneLiner,
        topics: input.topics.map((t) => `- ${t.title}: ${t.bullets.join("; ")}`).join("\n"),
        iWillSend: iOwe.map((t) => `${t.text}${due(t)}`),
        needFromYou: theyOwe.map((t) => `${t.text}${due(t)}`),
        decisions: decisions.map((d) => d.text),
        clientContext: [...input.topics.map((t) => t.title), ...input.constraints].join("; "),
        hasBookingLink: !!bookingUrl,
      }),
      schema: RECAP_SCHEMA,
      maxTokens: 8000,
    }),
  ) as RecapDraft;

  const content = allowlistRecap({
    brand_name: wispr.brandName || `${owner.first_name} ${owner.last_name ?? ""}`.trim(),
    call_date: shortDate(meeting.started_at, tz),
    where_we_are: res.where_we_are,
    i_will_send: iOwe.map((t) => ({ task_id: t.id, text: firstPerson(t.text), due_date: t.due_date })),
    need_from_you: theyOwe.map((t) => ({ task_id: t.id, text: t.text, due_date: t.due_date, done: t.status === "done" })),
    decisions: decisions.map((d) => d.text),
    useful_extra: res.useful_extra,
    booking_url: bookingUrl,
    suggested_slots: [],
    show_footer: wispr.recapFooter !== false,
  });

  const existing: Row[] = must(
    await db.from("recaps").select("id, token, status").eq("meeting_id", meetingId).order("id", { ascending: false }),
    "load recaps",
  ) ?? [];
  const draft = existing.find((r) => r.status === "draft");
  const live = existing.find((r) => r.status === "sent" || r.status === "viewed");
  let token: string;
  let recapId: number;
  if (draft) {
    token = draft.token;
    recapId = draft.id;
    must(await db.from("recaps").update({ content, language: clientLanguage }).eq("id", draft.id), "update recap");
  } else if (live) {
    token = live.token; // already with the client: leave the sent version alone
    recapId = live.id;
  } else {
    token = generateToken(32);
    const row = must(
      await db.from("recaps").insert({ meeting_id: meetingId, token, language: clientLanguage, content, status: "draft" }).select("id").single(),
      "insert recap",
    );
    recapId = row.id;
  }

  const recapLink = `${(ctx.appUrl ?? "http://localhost:5173").replace(/\/$/, "")}/#/r/${token}`;
  const body = (res.email_body_md ?? "")
    .replace(/\{\{recap_link\}\}/g, `Recap of our call: ${recapLink}`)
    .replace(/^.*\{\{booking_link\}\}.*$/gm, bookingUrl ? `Book the next call: ${bookingUrl}` : "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  must(
    await db.from("drafts").delete().eq("meeting_id", meetingId).eq("kind", "email").eq("status", "draft").is("task_id", null),
    "clear drafts",
  );
  const draftRow = must(
    await db
      .from("drafts")
      .insert({
        kind: "email",
        to_emails: clients.map((c) => c.email).filter(Boolean),
        cc_emails: [],
        subject: res.email_subject,
        body_md: body,
        language: clientLanguage,
        meeting_id: meetingId,
        contact_id: input.mainContactId,
        status: "draft",
      })
      .select("id")
      .single(),
    "insert draft",
  );
  return { recap_id: recapId, token, draft_id: draftRow.id };
}
