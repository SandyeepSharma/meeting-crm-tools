// FakeRest stand-ins for the Postgres views meetings_summary and promise_ledger.
import type { DataProvider, RaRecord } from "ra-core";

const all = (dp: DataProvider, resource: string) =>
  dp
    .getList(resource, {
      pagination: { page: 1, perPage: 10000 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    })
    .then((r) => r.data)
    .catch(() => [] as RaRecord[]);

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const daysLate = (task: {
  status?: string;
  due_date?: string | null;
}) => {
  if (task.status && task.status !== "open") return 0;
  if (!task.due_date) return 0;
  const due = new Date(task.due_date);
  due.setHours(0, 0, 0, 0);
  const diff = Math.round((startOfToday() - due.getTime()) / 86400000);
  return diff > 0 ? diff : 0;
};

export const enrichMeetingsForDemo = async (
  meetings: RaRecord[],
  dp: DataProvider,
) => {
  if (!meetings.length) return meetings;
  const [companies, scorecards, tasks, upsell, participants] =
    await Promise.all([
      all(dp, "companies"),
      all(dp, "scorecards"),
      all(dp, "tasks"),
      all(dp, "upsell_opportunities"),
      all(dp, "meeting_participants"),
    ]);
  return meetings.map((m) => {
    const sc = scorecards.find((s) => s.meeting_id === m.id);
    const mt = tasks.filter((t) => t.meeting_id === m.id);
    const mp = participants.filter((p) => p.meeting_id === m.id);
    return {
      ...m,
      company_name: companies.find((c) => c.id === m.company_id)?.name ?? null,
      score: sc?.overall ?? null,
      price_discussed: sc?.price_discussed ?? null,
      next_step_locked: sc?.next_step_locked ?? null,
      nb_promises: mt.length,
      nb_late: mt.filter((t) => daysLate(t as any) > 0).length,
      nb_upsell: upsell.filter((u) => u.meeting_id === m.id).length,
      participants: mp
        .filter((p) => p.role !== "mentioned")
        .map((p) => ({
          id: p.id,
          contact_id: p.contact_id,
          sales_id: p.sales_id,
          name: p.display_name,
          role: p.role,
          talk_pct: p.talk_pct,
        })),
      is_archived: !!m.archived_at,
      contact_ids: mp.map((p) => p.contact_id).filter((id) => id != null),
    };
  });
};

export const enrichTasksForDemo = async (
  tasks: RaRecord[],
  dp: DataProvider,
) => {
  if (!tasks.length) return tasks;
  const [meetings, contacts, companies] = await Promise.all([
    all(dp, "meetings"),
    all(dp, "contacts"),
    all(dp, "companies"),
  ]);
  const name = (id: unknown) => {
    const c = contacts.find((x) => x.id === id);
    return c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() : null;
  };
  return tasks.map((t) => {
    const m = meetings.find((x) => x.id === t.meeting_id);
    return {
      ...t,
      meeting_title: m?.title ?? null,
      meeting_started_at: m?.started_at ?? null,
      contact_name: name(t.contact_id),
      owner_contact_name: name(t.owner_contact_id),
      company_name: companies.find((c) => c.id === t.company_id)?.name ?? null,
      days_late: daysLate(t as any),
    };
  });
};

/** FakeRest stand-in for the Postgres view team_stats (the Team screen). */
export const teamStatsForDemo = async (dp: DataProvider) => {
  const [sales, meetings, tasks, scorecards] = await Promise.all([
    all(dp, "sales"),
    all(dp, "meetings"),
    all(dp, "tasks"),
    all(dp, "scorecards"),
  ]);
  const weekAgo = Date.now() - 7 * 86400000;
  return sales
    .filter((s) => !s.disabled)
    .map((s) => {
      const mine = meetings.filter((m) => m.owner_sales_id === s.id);
      const done = mine.filter(
        (m) => !m.is_private && m.status !== "scheduled" && m.started_at && new Date(m.started_at).getTime() > weekAgo,
      );
      const owned = tasks.filter(
        (t) =>
          (t.owner_sales_id ?? t.sales_id) === s.id &&
          (t.direction === "i_owe" || t.direction === "team"),
      );
      const scores = scorecards
        .filter((c) => mine.some((m) => m.id === c.meeting_id))
        .map((c) => Number(c.overall));
      const selfTalk = scorecards
        .filter((c) => mine.some((m) => m.id === c.meeting_id))
        .flatMap((c) => (c.talk ?? []).filter((x: any) => x.is_self).map((x: any) => Number(x.pct)));
      const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
      return {
        id: s.id,
        first_name: s.first_name,
        last_name: s.last_name,
        avatar: s.avatar ?? null,
        role: s.role,
        administrator: s.administrator,
        calls_this_week: done.length,
        minutes_this_week: done.reduce((n, m) => n + (m.duration_min ?? 0), 0),
        private_meetings: mine.filter((m) => m.is_private).length,
        promises_total: owned.length,
        promises_done: owned.filter((t) => t.status === "done").length,
        promises_late: owned.filter((t) => daysLate(t as any) > 0).length,
        avg_score: avg(scores),
        avg_talk_pct: avg(selfTalk),
      };
    });
};

/** FakeRest stand-in for the contacts view columns met_in and is_archived (T29). */
export const enrichContactsForDemo = async (contacts: RaRecord[], dp: DataProvider) => {
  if (!contacts.length) return contacts;
  const [meetings, participants, deals] = await Promise.all([
    all(dp, "meetings"),
    all(dp, "meeting_participants"),
    all(dp, "deals"),
  ]);
  const dead = ["won", "lost", "discarded", "done"];
  return contacts.map((c) => {
    const calls = participants
      .filter((p) => p.contact_id === c.id)
      .map((p) => {
        const m = meetings.find((x) => x.id === p.meeting_id);
        return m
          ? {
              id: m.id,
              title: m.title,
              started_at: m.started_at ?? null,
              kind: p.role === "mentioned" ? "mentioned" : "met",
              archived: !!m.archived_at,
            }
          : null;
      })
      .filter((x) => x != null)
      .sort((a, b) => (b!.started_at ?? "").localeCompare(a!.started_at ?? ""));
    const metCalls = calls.filter((x) => x!.kind === "met");
    const openDeal = deals.some(
      (d) => d.contact_ids?.includes?.(c.id) && !d.archived_at && !dead.includes(d.stage),
    );
    return {
      ...c,
      met_in: calls,
      nb_meetings: metCalls.length,
      source: metCalls.length ? "met" : "mentioned",
      met_meeting_ids: metCalls.map((x) => x!.id),
      met_by_sales_ids: [
        ...new Set(
          metCalls
            .map((x) => meetings.find((m) => m.id === x!.id)?.owner_sales_id)
            .filter((id) => id != null),
        ),
      ],
      is_archived: !!c.archived_at || (calls.length > 0 && calls.every((x) => x!.archived) && !openDeal),
    };
  });
};

/** Applies the list archive rule (hide archived unless asked) and paginates, since is_archived is computed. */
export const listWithArchive = async (
  dp: DataProvider,
  resource: "meetings" | "contacts",
  params: any,
  enrich: (rows: RaRecord[], dp: DataProvider) => Promise<RaRecord[]>,
) => {
  const { archived, is_archived, source, ...rest } = params.filter ?? {};
  const lookup = "id" in rest || "id_eq_any" in rest;
  const want: boolean | undefined =
    archived === true || archived === "true" || is_archived === true
      ? true
      : is_archived === false
        ? false
        : lookup
          ? undefined
          : false;
  const result = await dp.getList(resource, {
    ...params,
    filter: rest,
    pagination: { page: 1, perPage: 10000 },
  });
  let rows = await enrich(result.data, dp);
  if (want !== undefined) rows = rows.filter((r) => !!r.is_archived === want);
  if (source) rows = rows.filter((r) => r.source === source);
  const { page = 1, perPage = rows.length || 1 } = params.pagination ?? {};
  return { data: rows.slice((page - 1) * perPage, page * perPage), total: rows.length };
};

/** FakeRest stand-in for the companies view column nb_meetings. */
export const enrichCompaniesForDemo = async (companies: RaRecord[], dp: DataProvider) => {
  if (!companies.length) return companies;
  const meetings = await all(dp, "meetings");
  return companies.map((c) => ({
    ...c,
    nb_meetings: meetings.filter((m) => m.company_id === c.id && !m.archived_at && m.status !== "scheduled").length,
  }));
};
