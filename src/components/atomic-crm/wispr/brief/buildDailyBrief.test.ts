import { describe, expect, it } from "vitest";

import type { Contact, Deal, PromiseRow } from "../../types";
import type { Dossier, MeetingListItem } from "../types";
import { buildDailyBrief, localDay } from "./buildDailyBrief";

// Local noon, so local-day maths is the same in every timezone the tests run in.
const NOW = new Date(2026, 11, 8, 12, 0, 0);
const at = (dayOffset: number, hour = 12) =>
  new Date(2026, 11, 8 + dayOffset, hour, 0, 0).toISOString();

const task = (p: Partial<PromiseRow>): PromiseRow =>
  ({
    id: Math.random(),
    contact_id: null,
    type: "follow-up",
    text: "Do something",
    due_date: null,
    status: "open",
    direction: "i_owe",
    created_at: at(-10),
    days_late: 0,
    ...p,
  }) as PromiseRow;

const meeting = (p: Partial<MeetingListItem>): MeetingListItem =>
  ({
    id: 1,
    title: "Call",
    started_at: at(0, 15),
    status: "ready",
    is_private: false,
    summary_en: null,
    participants: [],
    ...p,
  }) as MeetingListItem;

const contact = (p: Partial<Contact>): Contact =>
  ({ id: 1, first_name: "Siddharth", last_name: "Sethi", status: "warm", ...p }) as Contact;

describe("buildDailyBrief", () => {
  it("dates the brief with the local day", () => {
    const brief = buildDailyBrief({ now: NOW, tasks: [], meetings: [] });
    expect(brief.date).toBe(localDay(NOW));
    expect(brief.blockers).toEqual([]);
    expect(brief.wins).toEqual([]);
  });

  it("puts late promises I owe first, oldest first, and they-owe items waiting over 3 days", () => {
    const brief = buildDailyBrief({
      now: NOW,
      meetings: [],
      tasks: [
        task({ text: "Send proposal", due_date: at(-2), contact_name: "Lalitha", meeting_id: 6, evidence_ts_sec: 120 }),
        task({ text: "Send storage costs", due_date: at(-25) }),
        task({ text: "Not late yet", due_date: at(2) }),
        task({ text: "Already done", due_date: at(-5), status: "done" }),
        task({ text: "Lalitha will send photos", direction: "they_owe", due_date: at(-5), contact_name: "Lalitha" }),
        task({ text: "Fresh ask", direction: "they_owe", due_date: at(-2) }),
      ],
    });
    expect(brief.blockers.map((l) => l.text)).toEqual([
      "Send storage costs",
      "Send proposal",
      "Lalitha will send photos",
    ]);
    expect(brief.blockers[0].meta).toBe("25d late");
    expect(brief.blockers[1]).toMatchObject({
      source: "meeting",
      link: "/meetings/6/show?tab=transcript&t=120",
      meta: "2d late, Lalitha",
    });
    expect(brief.blockers[0].source).toBe("manual");
    expect(brief.blockers[2].meta).toBe("Waiting 5 days on Lalitha");
  });

  it("lists today's calls in time order with a one-line prep from the dossier", () => {
    const dossier = {
      id: 1,
      meeting_id: 2,
      prepared_at: at(-1),
      pushed_to_wispr_at: null,
      content: {
        bring_this: ["Bring Pallavi's rates"],
        last_call_one_liner: "Agreed the floor",
        since_last_time: [],
        decisions: [],
        hesitations: [],
        upsell: [],
      },
    } as Dossier;
    const brief = buildDailyBrief({
      now: NOW,
      tasks: [],
      dossiers: [dossier],
      meetings: [
        meeting({ id: 2, title: "Sethi sync", started_at: at(0, 18), status: "scheduled" }),
        meeting({ id: 3, title: "Morning call", started_at: at(0, 9), summary_en: { one_liner: "Went well", topics: [] } }),
        meeting({ id: 4, title: "Tomorrow", started_at: at(1, 9) }),
      ],
    });
    expect(brief.today.map((l) => l.meta)).toEqual(["Went well", "Bring Pallavi's rates"]);
    expect(brief.today[1]).toMatchObject({ source: "calendar", link: "/meetings/2/show?tab=prep" });
    expect(brief.today[0].text).toMatch(/Morning call$/);
  });

  it("collects follow-ups due, hot leads going cold, and wins from the last day", () => {
    const deals = [
      { id: 7, name: "Birthday bot", stage: "won", stage_entered_at: at(0, 8) },
      { id: 8, name: "Old win", stage: "won", stage_entered_at: at(-5) },
    ] as Deal[];
    const brief = buildDailyBrief({
      now: NOW,
      meetings: [],
      deals,
      contacts: [
        contact({ id: 2, first_name: "Siddharth", next_follow_up: at(0), status: "hot", last_meeting_at: at(-3) }),
        contact({ id: 3, first_name: "Nandini", last_name: "Reddy", status: "hot", last_meeting_at: at(-13) }),
        contact({ id: 4, first_name: "Later", next_follow_up: at(4) }),
      ],
      tasks: [
        task({ text: "Ship the deck", due_date: at(0, 18) }),
        task({ text: "Closed yesterday", status: "done", done_date: at(0, 7) }),
        task({ text: "Closed last week", status: "done", done_date: at(-6) }),
      ],
    });
    expect(brief.follow_ups.map((l) => l.text)).toEqual(["Ship the deck", "Follow up with Siddharth Sethi"]);
    expect(brief.going_cold).toEqual([
      { text: "Nandini Reddy", source: "meeting", link: "/contacts/3/show", meta: "No call in 13 days" },
    ]);
    expect(brief.wins.map((l) => l.text)).toEqual(["Closed yesterday", "Birthday bot won"]);
  });

  it("never leaks a private meeting's summary into the prep line", () => {
    const brief = buildDailyBrief({
      now: NOW,
      tasks: [],
      meetings: [
        meeting({ is_private: true, summary_en: { one_liner: "Therapy notes", topics: [] } }),
      ],
    });
    expect(brief.today[0].meta).toBeNull();
  });
});
