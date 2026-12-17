import { describe, expect, it } from "vitest";
import { isPersonName, planContactUpdate, syncPeople } from "./people.ts";
import { excerptsFor } from "./peopleProfile.ts";

type Row = Record<string, any>;

/** Tiny in-memory stand in for the supabase-js query builder. */
function fakeDb(seed: Record<string, Row[]>) {
  const t: Record<string, Row[]> = JSON.parse(JSON.stringify(seed));
  let next = 100;
  const q = (table: string) => {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | Row[] = {};
    const f: [string, string, unknown][] = [];
    let wantSingle = false;
    const run = () => {
      const rows = (t[table] ??= []);
      const hit = rows.filter((r) => f.every(([k, kind, v]) => (kind === "eq" ? r[k] === v : r[k] !== v)));
      if (op === "insert") {
        const made = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: next++, ...p }));
        rows.push(...made);
        return { data: wantSingle ? made[0] : made, error: null };
      }
      if (op === "update") {
        hit.forEach((r) => Object.assign(r, payload));
        return { data: hit, error: null };
      }
      if (op === "delete") {
        t[table] = rows.filter((r) => !hit.includes(r));
        return { data: hit, error: null };
      }
      return { data: wantSingle ? hit[0] : hit, error: null };
    };
    const b: any = {
      select: () => b,
      insert: (p: Row | Row[]) => ((op = "insert"), (payload = p), b),
      update: (p: Row) => ((op = "update"), (payload = p), b),
      delete: () => ((op = "delete"), b),
      eq: (k: string, v: unknown) => (f.push([k, "eq", v]), b),
      neq: (k: string, v: unknown) => (f.push([k, "neq", v]), b),
      single: () => ((wantSingle = true), b),
      then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
    };
    return b;
  };
  return { db: { from: q }, t };
}

const self = { id: 1, names: ["Rahul Deshmukh", "Rahul"] };
const meeting = { id: 26, title: "Hemant Kapadia, content coaching", started_at: "2026-12-08T10:00:00Z" };

describe("isPersonName", () => {
  it("rejects labels and accepts names", () => {
    expect(isPersonName("Speaker 3")).toBe(false);
    expect(isPersonName("Unknown")).toBe(false);
    expect(isPersonName("")).toBe(false);
    expect(isPersonName("Hemant Kapadia")).toBe(true);
    expect(isPersonName("Om")).toBe(true);
  });
});

describe("planContactUpdate", () => {
  const base = { title: null, company_id: null, linkedin_url: null, city: null, relationship_type: null, ai_summary: null, email_jsonb: [], phone_jsonb: [] };
  const none = { title: null, company_id: null, linkedin: null, city: null, relationship: null, about: null, email: null, phone: null };
  it("fills empty fields", () => {
    const { patch, conflicts } = planContactUpdate(base, { ...none, title: "Founder", relationship: "client", email: "a@b.co", about: "Runs a studio" });
    expect(patch.title).toBe("Founder");
    expect(patch.relationship_type).toBe("client");
    expect(patch.email_jsonb).toEqual([{ email: "a@b.co", type: "Work" }]);
    expect(patch.ai_summary).toBe("Runs a studio");
    expect(conflicts).toEqual([]);
  });
  it("never overwrites a value, proposes instead", () => {
    const { patch, conflicts } = planContactUpdate({ ...base, title: "CEO", relationship_type: "peer", ai_summary: "Typed by hand" }, { ...none, title: "Founder", relationship: "client", about: "New line" });
    expect(patch).toEqual({});
    expect(conflicts.map((c) => c.field).sort()).toEqual(["relationship_type", "title"]);
  });
  it("treats a same value as no change", () => {
    const { patch, conflicts } = planContactUpdate({ ...base, title: "Founder" }, { ...none, title: "founder" });
    expect(patch).toEqual({});
    expect(conflicts).toEqual([]);
  });
});

describe("syncPeople", () => {
  const seed = () => ({
    contacts: [],
    companies: [],
    crm_memory: [],
    contact_notes: [],
    crm_change_proposals: [],
    meeting_participants: [
      { id: 1, meeting_id: 26, display_name: "Rahul Deshmukh", contact_id: null, sales_id: 1, role: "self" },
      { id: 2, meeting_id: 26, display_name: "Hemant Kapadia", contact_id: null, sales_id: null, role: "speaker_only", email: null, spoke: true },
      { id: 3, meeting_id: 26, display_name: "Speaker 2", contact_id: null, sales_id: null, role: "speaker_only", email: null, spoke: true },
    ],
  });

  it("creates the attendee, links the participant row, skips self and speaker labels", async () => {
    const { db, t } = fakeDb(seed());
    const r = await syncPeople({ db, meeting, self, people: [{ name: "Hemant Kapadia", present: true, role: "Founder", relationship: "client", about: "Coaches creators" }] });
    expect(r.created).toBe(1);
    expect(t.contacts).toHaveLength(1);
    expect(t.contacts[0]).toMatchObject({ first_name: "Hemant", last_name: "Kapadia", title: "Founder", relationship_type: "client", source: "met" });
    expect(t.meeting_participants.find((p) => p.id === 2)!.contact_id).toBe(t.contacts[0].id);
    expect(t.contact_notes).toHaveLength(1);
    expect(t.contact_notes[0].text).toContain("/meetings/26/show");
  });

  it("marks people only mentioned, and flips them to met when they attend later", async () => {
    const { db, t } = fakeDb(seed());
    await syncPeople({ db, meeting, self, people: [{ name: "Girish Hegde", present: false }] });
    const ganesh = () => t.contacts.find((c) => c.first_name === "Ganesh")!;
    expect(ganesh()).toMatchObject({ source: "mentioned", mentioned_in: [26] });
    await syncPeople({ db, meeting: { ...meeting, id: 31, title: "Ganesh call" }, self, people: [{ name: "Girish Hegde", present: true }] });
    expect(t.contacts.filter((c) => c.first_name === "Ganesh")).toHaveLength(1);
    expect(ganesh().source).toBe("met");
  });

  it("is idempotent for notes and contacts", async () => {
    const { db, t } = fakeDb(seed());
    const people = [{ name: "Hemant Kapadia", present: true }];
    await syncPeople({ db, meeting, self, people });
    const again = await syncPeople({ db, meeting, self, people });
    expect(again.created).toBe(0);
    expect(t.contacts).toHaveLength(1);
    expect(t.contact_notes).toHaveLength(1);
  });

  it("never touches a private meeting", async () => {
    const { db, t } = fakeDb(seed());
    const r = await syncPeople({ db, meeting: { ...meeting, is_private: true }, self, people: [{ name: "Ruhee Khan", present: true }] });
    expect(r.created).toBe(0);
    expect(t.contacts).toHaveLength(0);
  });

  it("proposes instead of overwriting a field that has a value", async () => {
    const s = seed();
    (s.contacts as Row[]).push({ id: 7, first_name: "Hemant", last_name: "Kapadia", title: "Coach", company_id: null, email_jsonb: [], phone_jsonb: [], source: "met", mentioned_in: [] });
    const { db, t } = fakeDb(s);
    await syncPeople({ db, meeting, self, people: [{ name: "Hemant Kapadia", present: true, role: "Founder", city: "Pune" }] });
    expect(t.contacts[0].title).toBe("Coach");
    expect(t.contacts[0].city).toBe("Pune");
    expect(t.crm_change_proposals).toHaveLength(1);
    expect(t.crm_change_proposals[0]).toMatchObject({ kind: "update_contact", status: "pending" });
  });
});

describe("excerptsFor", () => {
  it("finds lines that name the person", () => {
    const tr = "[00:01] Rahul: hi Hemant\n[00:02] Hemant: hello there\n[00:03] Rahul: Ganesh from VriddhiPad is great";
    expect(excerptsFor(tr, "Girish Hegde")).toHaveLength(1);
    expect(excerptsFor(tr, "Hemant Kapadia")).toHaveLength(2);
  });
});
