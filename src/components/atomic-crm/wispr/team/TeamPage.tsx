// Team (PRD 7.14, 7.15). Admins (owner, admin or administrator) see every member; members see
// only themselves. List from the team_stats view; /team/:salesId is the member detail with
// plain-sentence comparisons, calls, the delegated tasks board and the coaching inbox.
import type { Identifier } from "ra-core";
import { useGetIdentity, useGetList, useGetOne } from "ra-core";
import { CalendarDays, ChevronLeft, Lock, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { Sale } from "../../types";
import { shortDate } from "../shared/dates";
import { Avatarish, Card, EmptyState, PageHeader, ScorePill, SectionLabel } from "../shared/ui";
import type { MeetingListItem, TeamStats } from "../types";
import { averageDims, dimColumns, type ScoredMeeting } from "../scorecards/scoreUtils";
import { useScoredMeetings } from "../scorecards/useScoredMeetings";
import { AddMemberDialog } from "./AddMemberDialog";
import { CoachingInbox } from "./CoachingInbox";
import { TaskBoard } from "./TaskBoard";
import { SkillsRadar, TalkRing } from "./teamCharts";
import { comparisonSentences, monthPeriods, periodStats } from "./teamUtils";

/** Role from the sale row (the auth identity only carries id and name). */
const useTeamRole = () => {
  const { identity, isPending: p1 } = useGetIdentity();
  const { data: sale, isPending: p2 } = useGetOne<Sale>(
    "sales",
    { id: identity?.id as Identifier },
    { enabled: identity?.id != null },
  );
  const isAdmin = Boolean(
    sale && (sale.administrator || sale.role === "owner" || sale.role === "admin"),
  );
  return { me: identity?.id ?? null, isAdmin, isPending: p1 || (identity?.id != null && p2) };
};

const privateLabel = (n: number) => `${n} private meeting${n === 1 ? "" : "s"}`;

export const TeamPage = () => {
  const { salesId } = useParams<{ salesId?: string }>();
  const { me, isAdmin, isPending } = useTeamRole();
  if (isPending || me == null)
    return (
      <div>
        <PageHeader title="Team" />
        <Skeleton className="h-64 w-full rounded-[14px]" />
      </div>
    );
  // Members see only themselves, whatever the URL says.
  if (!isAdmin) return <MemberDetail salesId={me} isAdmin={false} />;
  if (salesId) return <MemberDetail salesId={salesId} isAdmin />;
  return <TeamList />;
};

TeamPage.path = "/team";

const TeamCalendarLink = () => (
  <Link
    to="/calendar?view=team"
    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] text-ink-2 no-underline hover:bg-hover hover:text-ink md:h-9"
  >
    <CalendarDays className="size-4" /> Team calendar
  </Link>
);

const TeamList = () => {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const { data: stats, isPending } = useGetList<TeamStats>("team_stats", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "first_name", order: "ASC" },
  });
  const { rows, rubric } = useScoredMeetings();
  const axes = dimColumns(rubric, rows).slice(0, 6);
  const dimsByOwner = useMemo(() => {
    const m = new Map<string, ScoredMeeting[]>();
    for (const r of rows) {
      const k = String(r.ownerId);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return m;
  }, [rows]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Team"
        subtitle="Calls, promises and coaching for everyone on the team. Private meetings only show as a count."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TeamCalendarLink />
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-ink px-3 text-[13px] font-medium text-page hover:opacity-90 md:h-9"
            >
              <UserPlus className="size-4" /> Add team member
            </button>
          </div>
        }
      />
      <AddMemberDialog open={adding} onOpenChange={setAdding} />
      {isPending ? (
        <Skeleton className="h-40 w-full rounded-[14px]" />
      ) : !stats?.length ? (
        <EmptyState title="No members yet" body="Invite people from Settings to see their calls here." />
      ) : (
        <>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-hairline text-left">
                  <th className="eyebrow px-4 py-2.5 font-semibold">Member</th>
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Calls this week</th>
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Hours</th>
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Promises kept</th>
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Late</th>
                  <th className="eyebrow px-2 py-2.5 text-center font-semibold">Avg score</th>
                  <th className="eyebrow px-2 py-2.5 text-center font-semibold">Talk ratio</th>
                  <th className="eyebrow px-4 py-2.5 text-center font-semibold">Skills</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s, i) => {
                  const kept = s.promises_total ? Math.round((s.promises_done / s.promises_total) * 100) : null;
                  return (
                    <tr
                      key={String(s.id)}
                      onClick={() => navigate(`/team/${s.id}`)}
                      className="rise-in cursor-pointer border-b border-hairline last:border-0 hover:bg-hover"
                      style={{ animationDelay: `${i * 35}ms` }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <Avatarish name={`${s.first_name} ${s.last_name}`} size={30} />
                          <div className="min-w-0">
                            <div className="font-medium text-ink">
                              {s.first_name} {s.last_name}
                            </div>
                            <div className="text-[11.5px] capitalize text-ink-3">
                              {s.role}
                              {s.private_meetings > 0 && (
                                <span className="ml-2 inline-flex items-center gap-1 normal-case">
                                  <Lock className="size-3" />
                                  {privateLabel(s.private_meetings)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="num px-2 py-3 text-right text-ink">{s.calls_this_week}</td>
                      <td className="num px-2 py-3 text-right text-ink-2">
                        {(s.minutes_this_week / 60).toFixed(1)}
                      </td>
                      <td className="num px-2 py-3 text-right text-ink-2">
                        {kept == null ? "-" : `${kept}%`}
                        <div className="text-[11px] text-ink-3">
                          {s.promises_done} of {s.promises_total}
                        </div>
                      </td>
                      <td
                        className={cn(
                          "num px-2 py-3 text-right",
                          s.promises_late > 0 ? "font-semibold text-brand-red" : "text-ink-3",
                        )}
                      >
                        {s.promises_late}
                      </td>
                      <td className="px-2 py-3 text-center">
                        {s.avg_score != null ? <ScorePill score={Number(s.avg_score)} /> : <span className="text-ink-3">-</span>}
                      </td>
                      <td className="px-2 py-3">
                        <div className="grid place-items-center">
                          <TalkRing pct={s.avg_talk_pct != null ? Number(s.avg_talk_pct) : null} />
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="grid place-items-center">
                          <SkillsRadar axes={axes} values={averageDims(dimsByOwner.get(String(s.id)) ?? [])} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <div className="flex flex-col gap-2 md:hidden">
            {stats.map((s) => {
              const kept = s.promises_total ? Math.round((s.promises_done / s.promises_total) * 100) : null;
              return (
                <Link
                  key={String(s.id)}
                  to={`/team/${s.id}`}
                  className="rounded-[14px] border border-hairline bg-surface p-3 no-underline"
                >
                  <div className="flex items-center gap-3">
                    <Avatarish name={`${s.first_name} ${s.last_name}`} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium text-ink">
                        {s.first_name} {s.last_name}
                      </div>
                      <div className="num text-[12px] text-ink-3">
                        {s.calls_this_week} calls this week, {(s.minutes_this_week / 60).toFixed(1)}h
                      </div>
                    </div>
                    <TalkRing pct={s.avg_talk_pct != null ? Number(s.avg_talk_pct) : null} size={36} />
                  </div>
                  <div className="num mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-2">
                    <span>Kept {kept == null ? "-" : `${kept}%`}</span>
                    <span className={s.promises_late > 0 ? "font-semibold text-brand-red" : ""}>
                      {s.promises_late} late
                    </span>
                    <span className="inline-flex items-center gap-1">
                      Score <ScorePill score={s.avg_score != null ? Number(s.avg_score) : null} />
                    </span>
                    {s.private_meetings > 0 && (
                      <span className="inline-flex items-center gap-1 text-ink-3">
                        <Lock className="size-3" /> {privateLabel(s.private_meetings)}
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

const MemberDetail = ({ salesId, isAdmin }: { salesId: Identifier; isAdmin: boolean }) => {
  const { data: stat } = useGetOne<TeamStats>("team_stats", { id: salesId });
  const { data: stats } = useGetList<TeamStats>("team_stats", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "first_name", order: "ASC" },
  });
  const { rows, nameOf } = useScoredMeetings();
  const { data: meetings } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "started_at", order: "DESC" },
  });

  const mine = rows.filter((r) => String(r.ownerId) === String(salesId));
  const myCalls = (meetings ?? []).filter(
    (m) => String(m.owner_sales_id) === String(salesId) && !m.is_private && m.status !== "scheduled",
  );
  const sentences = useMemo(() => {
    const { thisMonth, lastMonth } = monthPeriods();
    const all = meetings ?? [];
    const cur = periodStats(salesId, all, rows, thisMonth);
    const prev = periodStats(salesId, all, rows, lastMonth);
    let top: { id: string; stats: ReturnType<typeof periodStats> } | null = null;
    let scoredMembers = 0;
    for (const s of stats ?? []) {
      const st = periodStats(s.id, all, rows, thisMonth);
      if (st.avgScore == null) continue;
      scoredMembers++;
      if (!top || (top.stats.avgScore ?? 0) < st.avgScore) top = { id: String(s.id), stats: st };
    }
    const first = stat ? `${stat.first_name} ${stat.last_name}`.trim() : "They";
    return comparisonSentences(
      first,
      cur,
      prev,
      top
        ? { name: nameOf(top.id), stats: top.stats, isSelf: top.id === String(salesId), ofMany: scoredMembers > 1 }
        : null,
    );
  }, [meetings, rows, stats, salesId, stat?.first_name, stat?.last_name, nameOf]);

  const name = stat ? `${stat.first_name} ${stat.last_name}`.trim() : "Member";
  const scoreById = new Map(rows.map((r) => [String(r.meeting.id), r.sc.overall]));

  return (
    <div className="flex flex-col gap-6">
      {isAdmin && (
        <Link
          to="/team"
          className="-mb-4 inline-flex h-9 w-fit items-center gap-1 text-[12.5px] text-ink-3 no-underline hover:text-ink"
        >
          <ChevronLeft className="size-3.5" /> Team
        </Link>
      )}
      <PageHeader
        title={
          <span className="inline-flex items-center gap-3">
            <Avatarish name={name} size={34} />
            {name}
          </span>
        }
        subtitle={
          stat ? (
            <span className="capitalize">
              {stat.role}
              {stat.private_meetings > 0 && (
                <span className="ml-2 inline-flex items-center gap-1 normal-case">
                  <Lock className="size-3" /> {privateLabel(stat.private_meetings)}
                </span>
              )}
            </span>
          ) : null
        }
        actions={<TeamCalendarLink />}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="p-4">
          <SectionLabel>This month</SectionLabel>
          <ul className="flex flex-col gap-2 text-[14px] leading-6 text-ink-2" data-testid="member-sentences">
            {sentences.map((s) => (
              <li key={s} className="rise-in">
                {s}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-4">
          <SectionLabel>Calls</SectionLabel>
          {myCalls.length === 0 ? (
            <p className="text-[12.5px] text-ink-3">No calls recorded yet.</p>
          ) : (
            <ul className="flex max-h-[260px] flex-col overflow-y-auto">
              {myCalls.slice(0, 30).map((m) => (
                <li key={String(m.id)}>
                  <Link
                    to={`/meetings/${m.id}/show`}
                    className="flex min-h-10 items-center justify-between gap-2 rounded-lg px-1 no-underline hover:bg-hover"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] text-ink">{m.title}</span>
                      <span className="block text-[11px] text-ink-3">{shortDate(m.started_at)}</span>
                    </span>
                    <ScorePill score={scoreById.get(String(m.id)) ?? m.score} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <TaskBoard salesId={salesId} />

      <CoachingInbox rows={mine} canComment={isAdmin} />
    </div>
  );
};
