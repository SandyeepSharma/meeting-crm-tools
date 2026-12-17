// Turns the compact seed file (prd/seed format, see seed/demo.json) into table rows with ids.
// Shared by scripts/seed/load.ts (Supabase) and the FakeRest demo generator, so both stay identical.
// Pure TypeScript with no imports so it also runs under `node --experimental-strip-types`.

export type SeedFile = {
  today: string;
  owner: {
    first_name: string;
    last_name: string;
    email: string;
    wispr_account_name: string;
  };
  meetings: {
    id: string;
    t: string;
    d: string;
    h: string;
    min: number;
    c: string;
    link: string | null;
    s: string;
    /** Optional richer content (the invented demo seed uses all of these). */
    key?: string;
    segments?: { speaker: string; start_sec: number; end_sec: number; text: string }[];
    topics?: { title: string; ts_sec: number | null; bullets: string[] }[];
    dec?: { text: string; q?: string; ts?: number }[];
    recap?: { where_we_are: string[]; decisions: string[]; extra?: { title: string; body: string }; status: "draft" | "sent" | "viewed"; views?: number };
    /** Private meeting: counted in the app, no content stored. Value is the reason shown. */
    private?: string;
  }[];
  folders?: { name: string; color: string; clients: string[] }[];
  clients: {
    id: string;
    name: string;
    org: string;
    type: string;
    stage: string;
    value: string;
    heat: number;
    city: string;
    about: string;
    wants: string[];
    theyOwe: string[];
    upsell: { t: string; w: string }[];
    prep: string[];
    first: string;
    last: string;
    title: string;
    company: string | null;
    sector?: string | null;
    company_desc?: string;
    size?: number;
    rel: string;
    introduced_by?: string;
    deal: null | {
      name: string;
      stage: string;
      amount: number | null;
      price_floor?: number;
      category: string;
    };
  }[];
  promises: { c: string; m: string; t: string; due: string; who: string; q?: string; ts?: number; done?: boolean }[];
  events: { d: string; t: string; c: string }[];
  people: { id: string; n: string; g: number }[];
  edges: [string, string, string][];
  extraPeople: Record<
    string,
    { first: string; last: string; title: string; rel: string }
  >;
  scorecards: {
    m: string;
    c: string;
    t: string;
    min: number;
    talk: [string, number][];
    mono: number;
    q: number;
    sc: Record<string, number>;
    mo: [number, number, string, string][];
    hes: string[];
    coach: string[];
  }[];
};

type Row = Record<string, any> & { id: number };

export type SeedRows = {
  companies: Row[];
  contacts: Row[];
  deals: Row[];
  meetings: Row[];
  meeting_participants: Row[];
  tasks: Row[];
  upsell_opportunities: Row[];
  price_mentions: Row[];
  extracted_events: Row[];
  relationships: Row[];
  scorecards: Row[];
  scorecard_moments: Row[];
  meeting_decisions: Row[];
  dossiers: Row[];
  mindmaps: Row[];
  folders: Row[];
  recaps: Row[];
};

const DAY = 86400000;

const meetingTypeFor: Record<string, string> = {
  "Build project": "client-call",
  Partner: "partner-sync",
  Prospect: "client-call",
  "Brand deal": "brand-deal",
  "Peer / prospect": "client-call",
  Coaching: "coaching",
  "User research": "user-research",
  Agency: "partner-sync",
  Peer: "partner-sync",
};

const statusForHeat = (heat: number) =>
  heat >= 4 ? "hot" : heat === 3 ? "warm" : "cold";

const edgeKind = (label: string) => {
  const l = label.toLowerCase();
  if (l.includes("introduced")) return "introduced";
  if (l.includes("send contact")) return "referred";
  if (l.includes("past client") || l.includes("partner") || l.includes("manager") || l.includes("photo"))
    return "works_with";
  if (l.includes("pitching") || l.includes("reference") || l.includes("both"))
    return "knows";
  if (l.includes("uses")) return "knows";
  return "met_with";
};

const dimKey: Record<string, string> = {
  Discovery: "discovery",
  "Next steps": "next_steps",
  Pricing: "pricing",
  Rapport: "rapport",
  Interest: "interest",
};

/**
 * @param shiftToToday when true, every date moves so that seed.today becomes the real today
 * (used by the demo so "13 days late" stays true on any day you record).
 */
export const buildSeedRows = (
  seed: SeedFile,
  { shiftToToday = false, ownerSalesId = 1 } = {},
): SeedRows => {
  const seedToday = new Date(`${seed.today}T00:00:00+05:30`).getTime();
  const realToday = new Date();
  realToday.setHours(0, 0, 0, 0);
  const shift = shiftToToday ? Math.round((realToday.getTime() - seedToday) / DAY) * DAY : 0;
  const ist = (d: string, h = "10:00") =>
    new Date(new Date(`${d}T${h}:00+05:30`).getTime() + shift).toISOString();
  const day = (d: string) => ist(d, "18:00");
  const dateOnly = (d: string) =>
    new Date(new Date(`${d}T12:00:00+05:30`).getTime() + shift)
      .toISOString()
      .slice(0, 10);

  const rows: SeedRows = {
    companies: [],
    contacts: [],
    deals: [],
    meetings: [],
    meeting_participants: [],
    tasks: [],
    upsell_opportunities: [],
    price_mentions: [],
    extracted_events: [],
    relationships: [],
    scorecards: [],
    scorecard_moments: [],
    meeting_decisions: [],
    dossiers: [],
    mindmaps: [],
    folders: [],
    recaps: [],
  };
  const push = <K extends keyof SeedRows>(table: K, row: Omit<Row, "id">) => {
    const r = { id: rows[table].length + 1, ...row } as Row;
    rows[table].push(r);
    return r;
  };

  const companyByName = new Map<string, Row>();
  const contactByKey = new Map<string, Row>();
  const companyByClient = new Map<string, Row | undefined>();
  const dealByClient = new Map<string, Row>();
  const clientByKey = new Map(seed.clients.map((c) => [c.id, c]));

  // Companies, contacts, deals from clients
  for (const c of seed.clients) {
    let company: Row | undefined;
    if (c.company) {
      company = companyByName.get(c.company);
      if (!company) {
        company = push("companies", {
          name: c.company,
          sector: c.sector ?? null,
          size: c.size ?? null,
          description: c.company_desc ?? c.about,
          city: c.city || null,
          created_at: ist(seed.meetings.find((m) => m.c === c.id)?.d ?? seed.today),
          sales_id: ownerSalesId,
          priority: c.heat >= 4 ? "high" : c.heat === 3 ? "medium" : "low",
          source: ["referral"],
          stage_entered_at: ist(seed.meetings.find((m) => m.c === c.id)?.d ?? seed.today),
          custom: {},
          logo: null,
          context_links: [],
        });
        companyByName.set(c.company, company);
      }
    }
    companyByClient.set(c.id, company);
    const clientMeetings = seed.meetings.filter((m) => m.c === c.id);
    const first = clientMeetings[clientMeetings.length - 1];
    const last = clientMeetings[0];
    const contact = push("contacts", {
      first_name: c.first,
      last_name: c.last,
      title: c.title,
      company_id: company?.id ?? null,
      email_jsonb: [],
      phone_jsonb: [],
      avatar: null,
      linkedin_url: null,
      first_seen: first ? ist(first.d, first.h) : ist(seed.today),
      last_seen: last ? ist(last.d, last.h) : ist(seed.today),
      has_newsletter: false,
      tags: [],
      gender: null,
      sales_id: ownerSalesId,
      status: statusForHeat(c.heat),
      background: c.about,
      importance: c.heat >= 5 ? "urgent" : c.heat >= 4 ? "attention" : "low",
      relationship_type: c.rel,
      relation_note: `${c.type}. ${c.org}.`,
      first_contact_date: first ? dateOnly(first.d) : null,
      last_follow_up: last ? dateOnly(last.d) : null,
      next_follow_up: null,
      network_strength: Math.min(1, c.heat / 5),
      introduced_by_contact_id: null,
      language: seed.meetings.some((m) => m.segments) ? "en" : "hi-en",
      city: c.city || null,
      custom: { wants: c.wants, value: c.value, stage_label: c.stage },
      ai_summary: c.about,
      ai_summary_updated_at: ist(seed.today),
    });
    contactByKey.set(c.id, contact);

    if (c.deal) {
      const deal = push("deals", {
        name: c.deal.name,
        company_id: company?.id ?? null,
        contact_ids: [contact.id],
        categories: [c.deal.category],
        stage: c.deal.stage,
        description: `${c.about}\n\nWants: ${c.wants.join("; ")}`,
        amount: c.deal.amount,
        created_at: first ? ist(first.d, first.h) : ist(seed.today),
        updated_at: last ? ist(last.d, last.h) : ist(seed.today),
        archived_at: null,
        expected_closing_date: null,
        sales_id: ownerSalesId,
        index: rows.deals.length,
        source_meeting_id: null,
        stage_entered_at: last ? ist(last.d, last.h) : ist(seed.today),
        price_floor: c.deal.price_floor ?? null,
        currency: "INR",
        auto_created: true,
      });
      dealByClient.set(c.id, deal);
    }
  }

  // People who are not clients (graph only)
  for (const [key, p] of Object.entries(seed.extraPeople)) {
    const contact = push("contacts", {
      first_name: p.first,
      last_name: p.last,
      title: p.title,
      company_id: null,
      email_jsonb: [],
      phone_jsonb: [],
      avatar: null,
      linkedin_url: null,
      first_seen: ist(seed.today),
      last_seen: ist(seed.today),
      has_newsletter: false,
      tags: [],
      gender: null,
      sales_id: ownerSalesId,
      status: "cold",
      background: "",
      importance: "low",
      relationship_type: p.rel,
      relation_note: "Mentioned on a call",
      first_contact_date: null,
      last_follow_up: null,
      next_follow_up: null,
      network_strength: 0.15,
      introduced_by_contact_id: null,
      language: null,
      city: null,
      custom: {},
      ai_summary: null,
      ai_summary_updated_at: null,
    });
    contactByKey.set(key, contact);
  }
  for (const c of seed.clients) {
    if (c.introduced_by && contactByKey.has(c.introduced_by)) {
      contactByKey.get(c.id)!.introduced_by_contact_id = contactByKey.get(
        c.introduced_by,
      )!.id;
    }
  }

  // Meetings and participants
  const meetingByExt = new Map<string, Row>();
  for (const m of [...seed.meetings].reverse()) {
    const client = clientByKey.get(m.c);
    const company = companyByClient.get(m.c);
    const deal = dealByClient.get(m.c);
    const startedAt = ist(m.d, m.h);
    const meeting = push("meetings", {
      source: "wispr",
      external_id: m.id,
      title: m.t,
      started_at: startedAt,
      ended_at: new Date(new Date(startedAt).getTime() + m.min * 60000).toISOString(),
      duration_min: m.min,
      owner_sales_id: ownerSalesId,
      company_id: company?.id ?? null,
      deal_id: deal?.id ?? null,
      meeting_type: meetingTypeFor[client?.type ?? ""] ?? "client-call",
      language: seed.meetings.some((x) => x.segments) ? "en" : "hi-en",
      share_link: m.link,
      calendar_event_id: null,
      wispr_summary_md: null,
      wispr_notes_md: null,
      transcript_text: m.segments ? m.segments.map((x) => `${x.speaker}: ${x.text}`).join("\n") : null,
      transcript_segments: m.segments ?? null,
      summary_en: m.private ? null : { one_liner: m.s, topics: m.topics ?? [] },
      user_notes: null,
      is_private: !!m.private,
      private_reason: m.private ?? null,
      status: "ready",
      pipeline_step: null,
      pipeline_steps: [],
      processing_error: null,
      pipeline_version: "seed",
      folder_ids: [],
      created_at: startedAt,
      updated_at: startedAt,
    });
    meetingByExt.set(m.id, meeting);
    if (deal && !deal.source_meeting_id) deal.source_meeting_id = meeting.id;
    if (m.private) continue;
    const sc = seed.scorecards.find((s) => s.m === m.id);
    const selfPct = sc?.talk.find(([n]) => n === "You")?.[1] ?? null;
    const otherPct = sc?.talk.find(([n]) => n !== "You")?.[1] ?? null;
    push("meeting_participants", {
      meeting_id: meeting.id,
      contact_id: null,
      sales_id: ownerSalesId,
      display_name: `${seed.owner.first_name} ${seed.owner.last_name}`,
      email: null,
      speaker_label: seed.owner.wispr_account_name,
      role: "self",
      spoke: true,
      talk_pct: selfPct,
      label_confirmed: true,
    });
    const contact = contactByKey.get(m.c);
    if (contact) {
      push("meeting_participants", {
        meeting_id: meeting.id,
        contact_id: contact.id,
        sales_id: null,
        display_name: `${contact.first_name} ${contact.last_name}`.trim(),
        email: null,
        speaker_label: `${contact.first_name} ${contact.last_name}`.trim(),
        role: "attendee",
        spoke: true,
        talk_pct: otherPct,
        label_confirmed: false,
      });
    }
  }

  const latestMeetingFor = (clientKey: string) =>
    seed.meetings.find((m) => m.c === clientKey);

  // Promises: the two-way ledger
  const todayStr = seed.today;
  for (const p of seed.promises) {
    const meeting = meetingByExt.get(p.m);
    const contact = contactByKey.get(p.c);
    const theirs = p.who === "them";
    const unsure = !theirs && p.who !== "you";
    const lateDays = p.done ? 0 : Math.round(
      (new Date(todayStr).getTime() - new Date(p.due).getTime()) / DAY,
    );
    const big = /proposal|cost|price|quote/i.test(p.t);
    push("tasks", {
      contact_id: contact?.id ?? null,
      company_id: companyByClient.get(p.c)?.id ?? null,
      deal_id: dealByClient.get(p.c)?.id ?? null,
      meeting_id: meeting?.id ?? null,
      type: big ? "email" : "follow-up",
      text: theirs
        ? `${contact ? `${contact.first_name} ${contact.last_name}`.trim() : "They"} will ${/^(send|share|write|pitch|give|add|check|call|tell|confirm|reply)\b/i.test(p.t) ? "" : "send: "}${p.t.charAt(0).toLowerCase()}${p.t.slice(1)}`
        : `You will ${p.t.charAt(0).toLowerCase()}${p.t.slice(1)}`,
      due_date: day(p.due),
      done_date: p.done ? day(p.due) : null,
      sales_id: ownerSalesId,
      created_at: meeting?.started_at ?? ist(seed.today),
      direction: theirs ? "they_owe" : "i_owe",
      owner_sales_id: theirs ? null : ownerSalesId,
      owner_contact_id: theirs ? (contact?.id ?? null) : null,
      priority: big || lateDays > 7 ? 1 : lateDays > 0 ? 2 : 3,
      status: p.done ? "done" : "open",
      snoozed_until: null,
      due_source: "explicit",
      evidence_quote: p.q ?? null,
      evidence_ts_sec: p.ts ?? null,
      confidence: unsure ? 0.5 : 0.9,
      created_by: "ai",
      edited: false,
      draft_id: null,
      last_nudged_at: null,
    });
  }
  // Things clients owe that have no date yet
  for (const c of seed.clients) {
    const contact = contactByKey.get(c.id)!;
    const m = latestMeetingFor(c.id);
    for (const t of c.theyOwe) {
      const already = seed.promises.some(
        (p) => p.c === c.id && p.who === "them" && t.toLowerCase().includes(p.t.toLowerCase().slice(0, 12)),
      );
      if (already) continue;
      push("tasks", {
        contact_id: contact.id,
        company_id: companyByClient.get(c.id)?.id ?? null,
        deal_id: dealByClient.get(c.id)?.id ?? null,
        meeting_id: m ? meetingByExt.get(m.id)!.id : null,
        type: "follow-up",
        text: `${`${contact.first_name} ${contact.last_name}`.trim()} will send: ${t.charAt(0).toLowerCase()}${t.slice(1)}`,
        due_date: null,
        done_date: null,
        sales_id: ownerSalesId,
        created_at: m ? ist(m.d, m.h) : ist(seed.today),
        direction: "they_owe",
        owner_sales_id: null,
        owner_contact_id: contact.id,
        priority: 2,
        status: "open",
        snoozed_until: null,
        due_source: "none",
        evidence_quote: null,
        evidence_ts_sec: null,
        confidence: 0.8,
        created_by: "ai",
        edited: false,
        draft_id: null,
        last_nudged_at: null,
      });
    }
  }

  // Upsell, prices, events
  for (const c of seed.clients) {
    const m = latestMeetingFor(c.id);
    for (const u of c.upsell) {
      push("upsell_opportunities", {
        meeting_id: m ? meetingByExt.get(m.id)!.id : null,
        company_id: companyByClient.get(c.id)?.id ?? null,
        contact_id: contactByKey.get(c.id)!.id,
        title: u.t,
        rationale: u.w,
        evidence_quote: null,
        evidence_ts_sec: null,
        est_value: null,
        currency: "INR",
        status: "idea",
        edited: false,
        created_at: m ? ist(m.d, m.h) : ist(seed.today),
      });
    }
    if (c.deal?.price_floor || /Rs/.test(c.value)) {
      push("price_mentions", {
        meeting_id: m ? meetingByExt.get(m.id)!.id : null,
        company_id: companyByClient.get(c.id)?.id ?? null,
        contact_id: contactByKey.get(c.id)!.id,
        deal_id: dealByClient.get(c.id)?.id ?? null,
        text: c.value,
        amount: c.deal?.price_floor ?? c.deal?.amount ?? null,
        currency: "INR",
        kind: c.deal?.price_floor ? "floor" : "ask",
        evidence_ts_sec: null,
      });
    }
  }
  for (const e of seed.events) {
    push("extracted_events", {
      meeting_id: latestMeetingFor(e.c) ? meetingByExt.get(latestMeetingFor(e.c)!.id)!.id : null,
      title: e.t,
      event_date: dateOnly(e.d),
      is_approximate: /around|after/i.test(e.t),
      contact_id: contactByKey.get(e.c)?.id ?? null,
      company_id: companyByClient.get(e.c)?.id ?? null,
    });
  }
  // Next follow-ups from events
  for (const e of seed.events) {
    const contact = contactByKey.get(e.c);
    if (contact && !contact.next_follow_up) contact.next_follow_up = dateOnly(e.d);
  }

  // Upcoming meeting with a dossier: first event that reads like a call
  const upcoming = seed.events.find((e) => /sync|call/i.test(e.t));
  if (upcoming) {
    const client = clientByKey.get(upcoming.c)!;
    const contact = contactByKey.get(upcoming.c)!;
    const startedAt = ist(upcoming.d, "19:00");
    const meeting = push("meetings", {
      source: "calendar",
      external_id: null,
      title: upcoming.t,
      started_at: startedAt,
      ended_at: new Date(new Date(startedAt).getTime() + 3600000).toISOString(),
      duration_min: 60,
      owner_sales_id: ownerSalesId,
      company_id: companyByClient.get(upcoming.c)?.id ?? null,
      deal_id: null,
      meeting_type: meetingTypeFor[client.type] ?? "client-call",
      language: null,
      share_link: null,
      calendar_event_id: `seed-${upcoming.c}`,
      wispr_summary_md: null,
      wispr_notes_md: null,
      transcript_text: null,
      transcript_segments: null,
      summary_en: null,
      user_notes: null,
      is_private: false,
      private_reason: null,
      status: "scheduled",
      pipeline_step: null,
      pipeline_steps: [],
      processing_error: null,
      pipeline_version: null,
      folder_ids: [],
      created_at: ist(seed.today),
      updated_at: ist(seed.today),
    });
    push("meeting_participants", {
      meeting_id: meeting.id,
      contact_id: contact.id,
      sales_id: null,
      display_name: `${contact.first_name} ${contact.last_name}`.trim(),
      email: null,
      speaker_label: null,
      role: "attendee",
      spoke: false,
      talk_pct: null,
      label_confirmed: false,
    });
    const last = latestMeetingFor(upcoming.c);
    push("dossiers", {
      meeting_id: meeting.id,
      prepared_at: ist(seed.today, "07:45"),
      pushed_to_wispr_at: null,
      content: {
        since_last_time: last
          ? [{ text: last.s, source: "wispr", meeting_id: meetingByExt.get(last.id)!.id }]
          : [],
        last_call_one_liner: last?.s ?? null,
        decisions: [],
        bring_this: client.prep,
        hesitations: [],
        upsell: client.upsell.map((u) => u.t),
      },
    });
  }

  // Relationships (people graph)
  const nodeContact = (key: string) => contactByKey.get(key);
  for (const [from, to, label] of seed.edges) {
    const toC = nodeContact(to);
    if (!toC) continue;
    const fromC = from === "you" ? null : nodeContact(from);
    if (from !== "you" && !fromC) continue;
    const calls = seed.meetings.filter((m) => m.c === to).length;
    push("relationships", {
      from_contact_id: fromC?.id ?? null,
      to_contact_id: toC.id,
      kind: edgeKind(label),
      strength: from === "you" ? Math.min(1, 0.3 + calls * 0.2) : 0.5,
      source_meeting_id: null,
      evidence_quote: label,
      created_by: "ai",
      created_at: ist(seed.today),
    });
  }

  // Scorecards and moments
  for (const sc of seed.scorecards) {
    const meeting = meetingByExt.get(sc.m);
    if (!meeting) continue;
    const dims: Record<string, { score: number; why: string }> = {};
    for (const [label, score] of Object.entries(sc.sc)) {
      dims[dimKey[label] ?? label.toLowerCase()] = {
        score,
        why:
          label === "Pricing" && score <= 4
            ? "Money never came up in a useful way."
            : label === "Next steps" && score <= 5
              ? "No dated next step was locked."
              : `${label} scored ${score} of 10 on this call.`,
      };
    }
    const scores = Object.values(sc.sc);
    const overall = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10);
    push("scorecards", {
      meeting_id: meeting.id,
      rubric_id: 1,
      overall,
      dims,
      talk: sc.talk.map(([speaker, pct]) => ({
        speaker,
        pct,
        is_self: speaker === "You",
        questions: speaker === "You" ? sc.q : null,
        longest_monologue_sec: speaker === "You" ? Math.round(sc.mono * 60) : null,
      })),
      questions_by_owner: sc.q,
      longest_monologue_sec: Math.round(sc.mono * 60),
      price_discussed: (sc.sc.Pricing ?? 0) >= 5,
      next_step_locked: (sc.sc["Next steps"] ?? 0) >= 7,
      next_step_date: null,
      hesitations: sc.hes,
      coaching: sc.coach,
      reflection_question:
        (sc.sc.Pricing ?? 0) <= 4
          ? "What budget range would make this project a yes for them?"
          : "What would make them say yes on the next call?",
    });
    for (const [minute, sentiment, kind, note] of sc.mo) {
      push("scorecard_moments", {
        meeting_id: meeting.id,
        t_sec: Math.round(minute * 60),
        sentiment,
        kind,
        note,
        evidence_quote: null,
      });
    }
  }

  // Decisions: the one-liners double as the top decision for seeded calls
  for (const m of seed.meetings) {
    if (m.private) continue;
    const meeting = meetingByExt.get(m.id)!;
    if (m.dec?.length) {
      for (const d of m.dec) {
        push("meeting_decisions", {
          meeting_id: meeting.id,
          text: d.text,
          evidence_quote: d.q ?? null,
          evidence_ts_sec: d.ts ?? null,
          edited: false,
        });
      }
      continue;
    }
    const first = m.s.split(". ")[0];
    push("meeting_decisions", {
      meeting_id: meeting.id,
      text: first.endsWith(".") ? first : `${first}.`,
      evidence_quote: null,
      evidence_ts_sec: null,
      edited: false,
    });
  }

  // Folders (app-only, no Wispr mirror)
  for (const f of seed.folders ?? []) {
    const folder = push("folders", { name: f.name, external_id: null, color: f.color });
    for (const m of seed.meetings) {
      if (!m.private && f.clients.includes(m.c)) {
        const row = meetingByExt.get(m.id)!;
        row.folder_ids = [...(row.folder_ids as number[]), folder.id];
      }
    }
  }

  // Follow-up recaps for the calls that have one
  for (const m of seed.meetings) {
    if (!m.recap) continue;
    const meeting = meetingByExt.get(m.id)!;
    const mine = rows.tasks.filter((t) => t.meeting_id === meeting.id);
    const item = (t: Row) => ({
      task_id: t.id,
      text: String(t.text).replace(/^You will /, "").replace(/^.+? will (send: )?/, ""),
      due_date: t.due_date ? String(t.due_date).slice(0, 10) : null,
    });
    const sentAt = ist(m.d, "20:00");
    push("recaps", {
      meeting_id: meeting.id,
      token: `demo-recap-${rows.recaps.length + 1}`,
      language: "en",
      content: {
        brand_name: "Rahul Deshmukh",
        call_date: m.d,
        where_we_are: m.recap.where_we_are,
        i_will_send: mine.filter((t) => t.direction === "i_owe").map(item),
        need_from_you: mine.filter((t) => t.direction === "they_owe").map((t) => ({ ...item(t), done: false })),
        decisions: m.recap.decisions,
        useful_extra: m.recap.extra ?? null,
        booking_url: null,
        suggested_slots: [],
        show_footer: true,
      },
      status: m.recap.status,
      sent_at: m.recap.status === "draft" ? null : sentAt,
      first_viewed_at: m.recap.status === "viewed" ? sentAt : null,
      view_count: m.recap.views ?? 0,
      booking_clicked_at: null,
      expires_at: null,
      created_at: sentAt,
    });
  }

  return rows;
};
