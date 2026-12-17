// Scripted AI results for the FakeRest demo and Showcase mode. Every AiAction gets a plausible
// answer built from the invented demo seed, so the video and the e2e tests work offline.
import demoSeed from "../demo/demo-seed.json";
import type { AiAction, AiResultMap } from "./aiClient";
import type { AskSource, DailyBriefContent, Draft, DossierContent } from "../types";

const seed = demoSeed as any;
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));

// buildSeedRows pushes meetings in reverse seed order, so the first seed meeting gets the last id.
const idOf = (key: string): number => {
  const i = seed.meetings.findIndex((m: any) => m.key === key);
  return seed.meetings.length - i;
};
const meetingOf = (key: string) => seed.meetings.find((m: any) => m.key === key);

// Finds the quote in the meeting's transcript so every source links to a real moment.
const src = (key: string, quote: string): AskSource => {
  const m = meetingOf(key);
  const seg = (m.segments ?? []).find((s: any) =>
    s.text.toLowerCase().includes(quote.toLowerCase()),
  );
  return {
    meeting_id: idOf(key),
    meeting_title: m.t,
    date: m.d,
    ts_sec: seg?.start_sec ?? 0,
    quote,
  };
};

const ANSWERS: { match: RegExp; answer_md: string; sources: AskSource[] }[] = [
  {
    match: /price|floor|rate|minimum|budget|cost|rs\b|money/i,
    answer_md:
      "Three numbers are on the table. **Rs 6.4L** for the Sahyadri pilot, which is above what Siddharth can sign alone [1]. **Rs 4.2L** fixed for the Banyan discharge notes assistant [2]. And a **Rs 15K setup fee** per new shop with Chakra Cycles, with the margin still open between 30 and 40 percent [3].\n\nHarborline has no price yet, because the proposal is still owed.",
    sources: [
      src("fjord2", "more than I can sign without going back to them"),
      src("northgate1", "it is Rs 4.2 lakh as a fixed price"),
      src("windmill2", "Rs 15K per shop, paid by the shop"),
    ],
  },
  {
    match: /promise|owe|late|overdue|forgot/i,
    answer_md:
      "Your oldest open promise is the **Annapurna proposal**, due 5 Dec and still not sent [1]. Next are the example reminder flows for Kaveri Dental Care [2] and the data handling note for Banyan [3].",
    sources: [
      src("harbor1", "I will send you a proposal with the scope, the timeline and what hosting costs each month"),
      src("brightwell1", "I will send you two example flows"),
      src("northgate1", "I will send a one page note on how the data is handled"),
    ],
  },
  {
    match: /./,
    answer_md:
      "Sahyadri is the closest to a signature: Siddharth likes the pilot and will take the smaller option to his board [1]. Banyan Vets wants everything built inside their own cloud account [2].",
    sources: [
      src("fjord2", "I will take the smaller one to the board"),
      src("northgate1", "Then I build it inside your account"),
    ],
  },
];

const draft = (over: Partial<Draft>): Draft => ({
  id: 9001,
  kind: "email",
  to_emails: null,
  cc_emails: null,
  subject: null,
  body_md: null,
  language: "en",
  meeting_id: null,
  task_id: null,
  contact_id: null,
  status: "draft",
  sent_at: null,
  sent_message_id: null,
  created_at: new Date().toISOString(),
  ...over,
});

const FOLLOW_UP =
  "Hi Lalitha,\n\nThanks for the time today. Here is what I will send, and what I need from you.\n\n- I will send the proposal with scope, timeline and monthly hosting cost by Friday.\n- Could you send the list of wholesale accounts?\n- Let us fix the date for the bakery visit.\n\nBest,\nSam";

const SHORTER =
  "Hi Lalitha, thanks for today. I will send the proposal by Friday. Could you share the wholesale list, and confirm the bakery visit on the 14th?\n\nSam";
const WARMER =
  "Hi Lalitha,\n\nIt was lovely hearing how your grandfather wrote the first order sheet. I will get the proposal to you by Friday. Whenever you have a moment, the wholesale list would help a lot, and I am looking forward to the early shift on the 14th.\n\nWarmly,\nSam";
const FORMAL =
  "Dear Ms Iyer,\n\nThank you for your time today. I will send the proposal, including scope, timeline and monthly hosting cost, by Friday. I would be grateful for the list of wholesale accounts and confirmation of the bakery visit.\n\nRegards,\nSam";

const toDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

const dailyBrief = (date?: string): DailyBriefContent => ({
  date: date ?? toDay(),
  blockers: [
    { text: "Annapurna proposal is 5 days late", source: "meeting", link: `/meetings/${idOf("harbor1")}/show`, meta: "due 5 Dec" },
    { text: "Reminder flows for Kaveri Dental Care are still owed", source: "meeting", link: `/meetings/${idOf("brightwell1")}/show`, meta: "due 7 Dec" },
  ],
  today: [
    { text: "Sahyadri pilot scope call", source: "calendar", meta: "later today" },
    { text: "Send the revised quote with two options to Siddharth", source: "meeting", link: `/meetings/${idOf("fjord2")}/show` },
  ],
  follow_ups: [
    { text: "Nandini will share last quarter's no-show numbers", source: "meeting", link: `/meetings/${idOf("brightwell1")}/show`, meta: "due 9 Dec" },
    { text: "Sneha will introduce Gaurav from IT", source: "meeting", link: `/meetings/${idOf("northgate1")}/show`, meta: "due 8 Dec" },
  ],
  going_cold: [
    { text: "Ishita has not confirmed the budget in 8 days", source: "email", meta: "Rangoli Design Studio" },
  ],
  wins: [
    { text: "Qureshi and Sons use the stock tool every day", source: "meeting", link: `/meetings/${idOf("brandt2")}/show` },
  ],
});

const dossier = (meetingId: unknown): DossierContent => {
  const m =
    seed.meetings.find((x: any) => String(idOf(x.key)) === String(meetingId) && !x.private) ??
    meetingOf("fjord2");
  const client = seed.clients.find((c: any) => c.id === m.c) ?? seed.clients[0];
  return {
    who: [
      {
        contact_id: null,
        name: client.name,
        role: client.title ?? null,
        company: client.org ?? null,
        last_met: m.d,
        strength: 0.7,
        status: client.stage,
      },
    ],
    since_last_time: [{ text: m.s, source: "wispr", meeting_id: idOf(m.key) }],
    last_call_one_liner: m.s,
    decisions: [String(m.s).split(". ")[0]],
    bring_this: client.prep ?? ["Open promises from the last call"],
    hesitations: client.hes ?? ["Price was not discussed yet"],
    upsell: (client.upsell ?? []).map((u: any) => u.t),
  };
};

export const demoAi = async <A extends AiAction>(
  body: A,
): Promise<AiResultMap[A["action"]]> => {
  await wait(body.action === "sync_now" ? 900 : 600);
  const out = (v: unknown) => v as AiResultMap[A["action"]];
  switch (body.action) {
    case "process_meeting":
    case "deep_analysis":
      return out({ queued: true, status: "processing" });
    case "private_analyse":
      return out({ queued: true });
    case "private_passkey":
      throw new Error("The Private area needs the live backend.");
    case "split_meeting":
      return out({ first_id: body.meeting_id, second_id: body.meeting_id });
    case "ask": {
      const hit = ANSWERS.find((a) => a.match.test(body.question)) ?? ANSWERS[2];
      return out({ answer_md: hit.answer_md, sources: hit.sources });
    }
    case "draft_follow_up": {
      const text =
        body.tone === "shorter" ? SHORTER : body.tone === "warmer" ? WARMER : body.tone === "more_formal" ? FORMAL : FOLLOW_UP;
      return out({
        draft: draft({
          to_emails: ["elena@harborline.example"],
          subject: "Next steps from our call",
          body_md: text,
          meeting_id: body.meeting_id,
        }),
      });
    }
    case "draft_recap":
      return out({ recap_id: 1, token: "demo-recap-token" });
    case "draft_proposal":
      return out({ proposal_id: 1 });
    case "start_with_ai":
      return out({
        draft: draft({
          id: 9002,
          to_emails: ["elena@harborline.example"],
          subject: "Proposal: online ordering and baking planner",
          body_md:
            "Hi Lalitha,\n\nAttached is the proposal for the online ordering tool and the daily baking planner, with the scope, timeline and monthly hosting cost we discussed. Happy to walk you through it at the bakery on the 14th.\n\nSam",
          task_id: body.task_id,
        }),
      });
    case "nudge":
      return out({
        draft: draft({
          id: 9003,
          kind: "message",
          body_md:
            "Hi, a quick nudge on the wholesale account list from our call. Whenever you get a minute, a photo of the sheet is all I need to start.",
          task_id: body.task_id,
        }),
      });
    case "prepare_dossier":
      return out({ content: dossier(body.meeting_id) });
    case "push_prep_to_wispr":
      return out({ ok: true });
    case "wispr_folder_sync":
      return out({ ok: true });
    case "daily_brief":
      return out({ content: dailyBrief(body.date) });
    case "weekly_digest":
      return out({
        content: {
          week_start: body.week_start ?? toDay(-6),
          calls: 6,
          hours: 7.5,
          top_calls: [
            { meeting_id: idOf("fjord2"), title: meetingOf("fjord2").t, score: 86 },
            { meeting_id: idOf("tidewater1"), title: meetingOf("tidewater1").t, score: 80 },
          ],
          weakest_call: {
            meeting_id: idOf("brightwell1"),
            title: meetingOf("brightwell1").t,
            score: 56,
            tip: "Ask who else signs and name a price range before the call ends.",
          },
          promises: { made: 9, kept: 4, late: 3 },
          money: [
            { text: "Fixed price of Rs 4.2L quoted to Banyan Vets", meeting_id: idOf("northgate1") },
            { text: "Two quote options coming for Sahyadri", meeting_id: idOf("fjord2") },
          ],
          deals_moved: [],
          new_people: [],
          went_cold: [],
          next_week: [
            { meeting_id: idOf("fjord2"), title: meetingOf("fjord2").t, date: toDay(1), prep_ready: true },
          ],
        },
      });
    case "translate_transcript":
      return out({ ok: true });
    case "summarise_contact":
      return out({
        summary:
          "Two calls in two weeks. Warm and moving fast. You owe a revised quote, and they owe a signed NDA and sandbox access.",
      });
    case "sync_now":
      return out({ started: true });
    case "setup_check":
      return out({ ok: true, detail: "Demo mode: everything is connected." });
    case "open_in_tldraw":
      return out({ board_url: null, started: true });
    case "send_email":
      return out({ ok: true, message_id: "demo-message-id" });
    case "import_transcript":
      return out({ meeting_id: idOf("fjord2") });
    case "meeting_chat":
      return out({
        message: {
          role: "assistant",
          text: "In demo mode I can only answer from the recap. Connect the CRM to ask the transcript.",
          at: new Date().toISOString(),
          proposals: [],
        },
      });
    case "command":
      return out({
        reply: /late|promise|owe/i.test(body.text)
          ? "Opening your late promises."
          : "Here is the matching view.",
        navigate: /late|promise|owe/i.test(body.text) ? "/action-items" : undefined,
      });
    default:
      return out({ ok: true });
  }
};
