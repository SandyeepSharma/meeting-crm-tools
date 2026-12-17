import { describe, expect, it } from "vitest";
import { applySplit, boundaryCandidates, detectSplit, lineOffsetFor, turnsOf } from "./split.ts";
import { ingestMeeting } from "./ingest.ts";

// Two calls in one recording: Lakshmi call ends with "Bye", then "hello, hi Siddharth" starts the next.
const filler = (who: string, other: string, n: number, tag: string) =>
  Array.from({ length: n }, (_, i) => `${i % 2 ? other : who}:  ${tag} line ${i} about the plan and the budget.`).join("\n");
const FIRST = filler("Rahul", "Lakshmi Rao", 12, "first");
const SECOND = filler("Rahul", "Ravi Menon", 12, "second");
const RAW = `${FIRST}\nLakshmi Rao:  Okay, all the best for your next meeting.\nRahul:  Bye-bye, see you.\nRahul:  हेलो, हाय अर्जुन।\nRavi Menon:  Hey Rahul, how's it going?\nRahul:  Hi Vikram.\n${SECOND}`;
const SINGLE = filler("Rahul", "Lakshmi Rao", 30, "only").replace("only line 5", "hello again, one more thing");

type Row = Record<string, any>;
// Tiny in-memory stand-in for the supabase-js query builder (only what split.ts and ingest.ts use).
function fakeDb(tables: Record<string, Row[]>) {
  let nextId = 100;
  const q = (name: string) => {
    const rows = () => tables[name] ?? (tables[name] = []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: any;
    let single = false;
    let maybe = false;
    const run = () => {
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (op === "insert") {
        const row = { id: nextId++, ...payload };
        rows().push(row);
        return { data: single ? row : [row], error: null };
      }
      if (op === "update") hit.forEach((r) => Object.assign(r, payload));
      if (op === "delete") tables[name] = rows().filter((r) => !hit.includes(r));
      if (single || maybe) return { data: hit[0] ?? null, error: single && !hit[0] ? { message: "no row" } : null };
      return { data: hit, error: null };
    };
    const b: any = {
      select: () => b,
      insert: (p: Row) => ((op = "insert"), (payload = p), b),
      update: (p: Row) => ((op = "update"), (payload = p), b),
      delete: () => ((op = "delete"), b),
      eq: (k: string, v: any) => (filters.push((r) => r[k] === v), b),
      lt: (k: string, v: any) => (filters.push((r) => r[k] < v), b),
      gt: (k: string, v: any) => (filters.push((r) => r[k] > v), b),
      order: () => b,
      limit: () => b,
      single: () => ((single = true), b),
      maybeSingle: () => ((maybe = true), b),
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  return { from: q, tables };
}

const baseMeeting = (over: Row = {}) => ({
  id: 1, external_id: "abc", source: "wispr", title: "Lakshmi and Siddharth", transcript_text: RAW, is_private: false, status: "synced",
  started_at: "2026-12-10T06:40:00.000Z", ended_at: "2026-12-10T08:30:00.000Z", owner_sales_id: 1, folder_ids: [], ...over,
});

describe("split detection", () => {
  it("finds the goodbye then greeting boundary and nothing in a single call", () => {
    const turns = turnsOf(RAW);
    const c = boundaryCandidates(turns, RAW.length);
    expect(c).toHaveLength(1);
    expect(turns[c[0]].text).toContain("हाय अर्जुन");
    const t2 = turnsOf(SINGLE);
    expect(boundaryCandidates(t2, SINGLE.length)).toEqual([]); // a hello with no goodbye before it
  });

  it("asks Haiku only when a boundary exists, and validates the turn it names", async () => {
    const calls: any[] = [];
    const llm = async (req: any) => (calls.push(req), { two_calls: true, second_call_starts_at: 14, second_title: "Ravi Menon call", reason: "new greeting" });
    const db = fakeDb({ meeting_participants: [], calendar_watch: [] });
    const plan = await detectSplit({ db, llm }, baseMeeting());
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe("haiku");
    expect(plan?.turn).toBe(14);
    expect(RAW.slice(plan!.offset)).toMatch(/^Rahul: {2}हेलो/);

    calls.length = 0;
    expect(await detectSplit({ db, llm }, baseMeeting({ transcript_text: SINGLE }))).toBeNull();
    expect(calls).toHaveLength(0);

    const wrong = async () => ({ two_calls: true, second_call_starts_at: 2, second_title: null, reason: "x" });
    expect(await detectSplit({ db, llm: wrong }, baseMeeting())).toBeNull(); // turn 2 was not in the excerpts
    const no = async () => ({ two_calls: false, second_call_starts_at: null, second_title: null, reason: "same call" });
    expect(await detectSplit({ db, llm: no }, baseMeeting())).toBeNull();
  });

  it("uses two overlapping calendar events as a trigger and for the times", async () => {
    const noGoodbye = filler("Rahul", "Lakshmi", 30, "x");
    const db = fakeDb({
      meeting_participants: [],
      calendar_watch: [
        { external_id: "e1", title: "Lakshmi", starts_at: "2026-12-10T06:30:00.000Z", ends_at: "2026-12-10T07:30:00.000Z" },
        { external_id: "e2", title: "Siddharth and Vikram", starts_at: "2026-12-10T07:30:00.000Z", ends_at: "2026-12-10T08:30:00.000Z" },
        { external_id: "e3", title: "Later", starts_at: "2026-12-10T11:30:00.000Z", ends_at: "2026-12-10T12:00:00.000Z" },
      ],
    });
    let shown = "";
    const llm = async (req: any) => ((shown = req.prompt), { two_calls: true, second_call_starts_at: 15, second_title: null, reason: "calendar" });
    const plan = await detectSplit({ db, llm }, baseMeeting({ transcript_text: noGoodbye }));
    expect(shown).toContain("Siddharth and Vikram");
    expect(shown).not.toContain("Later");
    expect(plan?.events.map((e) => e.external_id)).toEqual(["e1", "e2"]);
  });
});

describe("applySplit", () => {
  const setup = (over: Row = {}) =>
    fakeDb({
      meetings: [baseMeeting(over)],
      meeting_participants: [
        { id: 10, meeting_id: 1, display_name: "Rahul", speaker_label: "Rahul", role: "self", sales_id: 1 },
        { id: 11, meeting_id: 1, display_name: "Lakshmi Rao", speaker_label: "Lakshmi Rao", role: "attendee" },
        { id: 12, meeting_id: 1, display_name: "Ravi Menon", speaker_label: "Ravi Menon", role: "attendee" },
        { id: 13, meeting_id: 1, display_name: "Vikram Bhatt", speaker_label: null, role: "attendee" },
      ],
      tasks: [{ id: 1, meeting_id: 1 }],
    });
  const derived = [{ table: "tasks", column: "meeting_id" }];

  it("creates the #2 meeting, splits text, times and people, and clears derived rows", async () => {
    const db = setup();
    const offset = RAW.indexOf("Rahul:  हेलो");
    const { second_id } = await applySplit(db as any, 1, { offset, derived });
    const [first, second] = [db.tables.meetings.find((m) => m.id === 1)!, db.tables.meetings.find((m) => m.id === second_id)!];
    expect(second.external_id).toBe("abc#2");
    expect(first.transcript_text.endsWith("Bye-bye, see you.")).toBe(true);
    expect(second.transcript_text.startsWith("Rahul:  हेलो")).toBe(true);
        expect(first.pipeline_version).toBeNull();
    expect(first.ended_at).toBe(second.started_at);
    expect(second.ended_at).toBe("2026-12-10T08:30:00.000Z");
    const names = (id: number) => db.tables.meeting_participants.filter((p) => p.meeting_id === id).map((p) => p.display_name).sort();
    expect(names(1)).toEqual(["Lakshmi Rao", "Rahul"]);
    expect(names(second_id)).toEqual(["Ravi Menon", "Rahul", "Vikram Bhatt"]);
    expect(db.tables.tasks).toHaveLength(0);
  });

  it("takes times from the calendar events and refuses to split twice", async () => {
    const db = setup();
    const offset = RAW.indexOf("Rahul:  हेलो");
    const events = [
      { external_id: "e1", title: "Lakshmi", starts_at: "2026-12-10T06:30:00.000Z", ends_at: "2026-12-10T07:34:00.000Z" },
      { external_id: "e2", title: "Siddharth and Vikram", starts_at: "2026-12-10T07:35:00.000Z", ends_at: "2026-12-10T08:30:00.000Z" },
    ];
    const { second_id } = await applySplit(db as any, 1, { offset, events, derived });
    const second = db.tables.meetings.find((m) => m.id === second_id)!;
    expect(second.started_at).toBe("2026-12-10T07:35:00.000Z");
    expect(second.title).toBe("Siddharth and Vikram");
    expect(second.calendar_event_id).toBe("e2");
    expect(db.tables.meetings.find((m) => m.id === 1)!.ended_at).toBe("2026-12-10T07:34:00.000Z");
    await expect(applySplit(db as any, 1, { offset, derived })).rejects.toThrow(/Already split/);
    await expect(applySplit(db as any, second_id, { offset: 10, derived })).rejects.toThrow(/part of a split/);
  });

  it("locates a manual split line by its text and occurrence", () => {
    const raw = "A:  hello\nB:  ok\nA:  hello\nB:  fine";
    expect(lineOffsetFor(raw, "hello", 1)).toBe(raw.indexOf("A:  hello", 5));
    expect(lineOffsetFor(raw, "missing")).toBeNull();
  });
});

describe("re-sync of a split recording", () => {
  it("does not overwrite the split parent or create a duplicate", async () => {
    const db = fakeDb({
      sales: [{ id: 1, wispr_account_name: "Rahul", administrator: true, first_name: "Rahul", last_name: "K" }],
      configuration: [{ config: {} }],
      folders: [],
      meetings: [baseMeeting({ transcript_text: "first half only", ended_at: "2026-12-10T07:34:00.000Z", pipeline_version: "w5" }), baseMeeting({ id: 2, external_id: "abc#2", transcript_text: "second half" })],
      meeting_participants: [],
      contacts: [],
    });
    const res = await ingestMeeting(db as any, { external_id: "abc", title: "Lakshmi and Siddharth", transcript_text: RAW, started_at: "2026-12-10T06:40:00.000Z", ended_at: "2026-12-10T08:30:00.000Z", participants: [{ name: "Ravi Menon" }] });
    expect(res).toMatchObject({ meeting_id: 1, created: false, needs_processing: false });
    expect(db.tables.meetings).toHaveLength(2);
    expect(db.tables.meetings[0].transcript_text).toBe("first half only");
    expect(db.tables.meetings[0].ended_at).toBe("2026-12-10T07:34:00.000Z");
    expect(db.tables.meeting_participants).toHaveLength(0);
  });
});
