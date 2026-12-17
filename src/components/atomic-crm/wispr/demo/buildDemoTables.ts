// Demo database for FakeRest (make start-demo) and Showcase mode: the anonymised seed,
// dates shifted so the story ("10 days late", "call in 42 min") holds on any day.
import demoSeed from "./demo-seed.json";
import {
  buildSeedRows,
  type SeedFile,
  type SeedRows,
} from "../seed/buildSeedRows";
import { wisprDefaultConfiguration } from "../defaultConfig";

export type WisprDemoTables = SeedRows & {
  proposals: any[];
  drafts: any[];
  crm_change_proposals: any[];
  coaching_comments: any[];
  scorecard_rubrics: any[];
  meeting_chunks: any[];
  briefs: any[];
  asks: any[];
  notifications: any[];
  sync_runs: any[];
  saved_filters: any[];
};

export const DEMO_OWNER_ID = 0;

// Invented follow-up reasons (T29): contact name -> days from today, why, and the call title it came from.
const DEMO_FOLLOW_UPS: Record<string, { days: number; note: string; meeting: string }> = {
  "Lalitha Iyer": { days: 4, note: "Send the ordering tool proposal with three price options", meeting: "Annapurna: ordering tool scope" },
  "Siddharth Sethi": { days: 0, note: "Confirm pilot scope and the start date", meeting: "Sahyadri: pilot pricing" },
  "Nandini Reddy": { days: -3, note: "Ask if the reminder wording was approved by the clinic owner", meeting: "Kaveri Dental Care: appointment reminders" },
  "Sneha Joshi": { days: 8, note: "Decision call after the partners meet", meeting: "Banyan Vets: discharge notes" },
  "Zubin Mistry": { days: 2, note: "Send the reseller terms with the volume tiers", meeting: "Chakra Cycles: reseller terms" },
  "Ishita Nair": { days: 6, note: "Share the client portal mock-up", meeting: "Rangoli Design Studio: client portal" },
};

const addDemoFollowUps = (rows: SeedRows) => {
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  for (const c of rows.contacts) {
    const f = DEMO_FOLLOW_UPS[`${c.first_name} ${c.last_name ?? ""}`.trim()];
    if (!f) continue;
    c.next_follow_up = day(f.days);
    c.next_follow_up_note = f.note;
    c.next_follow_up_meeting_id = rows.meetings.find((m) => m.title === f.meeting)?.id ?? null;
  }
};

export const buildDemoTables = (): WisprDemoTables => {
  const rows = buildSeedRows(demoSeed as unknown as SeedFile, {
    shiftToToday: true,
    ownerSalesId: DEMO_OWNER_ID,
  });

  // Give the team members a few meetings so the Team view has data.
  const teamOwners = [1, 2, 3];
  rows.meetings.forEach((m, i) => {
    if (m.status !== "scheduled" && i % 4 === 3) {
      m.owner_sales_id = teamOwners[i % teamOwners.length];
    }
  });

  // Upcoming call later today for the "NOW" card.
  const upcoming = rows.meetings.find((m) => m.status === "scheduled");
  if (upcoming) {
    const soon = new Date(Date.now() + 42 * 60000);
    soon.setSeconds(0, 0);
    upcoming.started_at = soon.toISOString();
    upcoming.ended_at = new Date(soon.getTime() + 3600000).toISOString();
  }

  addDemoFollowUps(rows);

  // A few calls have notes written for the client, so Meetings > Notes has something to show.
  rows.meetings
    .filter((m) => !m.is_private && m.status !== "scheduled" && m.summary_en?.one_liner)
    .slice(0, 3)
    .forEach((m) => {
      m.client_summary = {
        tldr: { paragraph: m.summary_en.one_liner, bullets: [] },
        sections: [],
        done_so_far: [],
        generated_at: new Date().toISOString(),
      };
    });

  const now = new Date().toISOString();
  return {
    ...rows,
    saved_filters: [],
    proposals: [],
    drafts: [],
    crm_change_proposals: [],
    coaching_comments: [],
    scorecard_rubrics: [
      {
        id: 1,
        name: "Consultant default",
        meeting_types: null,
        criteria: wisprDefaultConfiguration.rubric,
      },
    ],
    meeting_chunks: [],
    briefs: [],
    asks: [],
    notifications: [
      {
        id: 1,
        sales_id: DEMO_OWNER_ID,
        kind: "meeting_ready",
        title: "Your last call is ready",
        body: "Promises, recap and scorecard are in.",
        link: `/meetings/${rows.meetings[rows.meetings.length - 2]?.id ?? 1}/show`,
        read_at: null,
        created_at: now,
      },
    ],
    sync_runs: [
      {
        id: 1,
        started_at: now,
        finished_at: now,
        source: "demo",
        meetings_seen: rows.meetings.length,
        meetings_new: 0,
        errors: null,
        log: "Demo data",
      },
    ],
  };
};
