// Scorecards (PRD 7.14): every scored call with its five dimension scores, talk share and
// questions; the weekly trend per member; and the rubric editor.
import { useGetIdentity } from "ra-core";
import { Check, Minus } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { useIsTeamAdmin } from "../layout/Sidebar";
import { shortDate } from "../shared/dates";
import { Card, EmptyState, PageHeader, ScorePill, SectionLabel } from "../shared/ui";
import { RubricList } from "./RubricEditor";
import { TrendChart } from "./TrendChart";
import { dimColumns, weeklyTrend, type ScoredMeeting } from "./scoreUtils";
import { useScoredMeetings } from "./useScoredMeetings";

const dimTone = (v: number | undefined) =>
  v == null ? "text-ink-3" : v >= 7 ? "text-good" : v >= 5 ? "text-ink-2" : "text-brand-red";

const Bool = ({ v, yes, no }: { v: boolean | null | undefined; yes: string; no: string }) =>
  v == null ? (
    <span className="text-ink-3">-</span>
  ) : v ? (
    <span className="inline-flex items-center gap-1 text-good" title={yes}>
      <Check className="size-3.5" /> <span className="sr-only">{yes}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-ink-3" title={no}>
      <Minus className="size-3.5" /> <span className="sr-only">{no}</span>
    </span>
  );

export const ScorecardsPage = () => {
  const navigate = useNavigate();
  const isAdmin = useIsTeamAdmin();
  const { identity } = useGetIdentity();
  const { rows: allRows, rubric, nameOf, sales, isPending } = useScoredMeetings();
  const [member, setMember] = useState("");

  // Members see only their own calls.
  const rows = useMemo(
    () =>
      allRows.filter((r) =>
        !isAdmin
          ? String(r.ownerId) === String(identity?.id)
          : !member || String(r.ownerId) === member,
      ),
    [allRows, isAdmin, identity?.id, member],
  );
  const dims = dimColumns(rubric, rows);
  const trend = useMemo(() => weeklyTrend(rows), [rows]);
  const avg = rows.length
    ? Math.round(rows.reduce((s, r) => s + (r.sc.overall ?? 0), 0) / rows.length)
    : null;
  const open = (r: ScoredMeeting) => navigate(`/meetings/${r.meeting.id}/show?tab=scorecard`);

  if (isPending)
    return (
      <div>
        <PageHeader title="Scorecard" />
        <Skeleton className="h-64 w-full rounded-[14px]" />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Scorecard"
        subtitle={
          rows.length
            ? `${rows.length} scored call${rows.length === 1 ? "" : "s"}, average ${avg} of 100.`
            : "Calls are scored once they are processed."
        }
        actions={
          isAdmin && sales.length > 1 ? (
            <select
              aria-label="Member"
              value={member}
              onChange={(e) => setMember(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-2 text-[13px] text-ink"
            >
              <option value="">Everyone</option>
              {sales.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {s.first_name} {s.last_name}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />

      {rows.length === 0 ? (
        <EmptyState
          title="No scored calls yet"
          body="Once a call is processed it gets a score for discovery, next steps, pricing, rapport and interest."
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-hairline text-left">
                  <th className="eyebrow px-4 py-2.5 font-semibold">Call</th>
                  <th className="eyebrow px-2 py-2.5 font-semibold">Overall</th>
                  {dims.map((d) => (
                    <th key={d.key} className="eyebrow px-2 py-2.5 text-right font-semibold">
                      {d.label}
                    </th>
                  ))}
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Talk</th>
                  <th className="eyebrow px-2 py-2.5 text-right font-semibold">Questions</th>
                  <th className="eyebrow px-2 py-2.5 text-center font-semibold">Price</th>
                  <th className="eyebrow px-4 py-2.5 text-center font-semibold">Next step</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={String(r.sc.id)}
                    onClick={() => open(r)}
                    className="rise-in cursor-pointer border-b border-hairline last:border-0 hover:bg-hover"
                    style={{ animationDelay: `${i * 35}ms` }}
                  >
                    <td className="max-w-[280px] px-4 py-2.5">
                      <div className="truncate font-medium text-ink">{r.meeting.title}</div>
                      <div className="text-[11.5px] text-ink-3">
                        {shortDate(r.meeting.started_at)}
                        {sales.length > 1 ? `, ${nameOf(r.ownerId)}` : ""}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <ScorePill score={r.sc.overall} />
                    </td>
                    {dims.map((d) => {
                      const v = r.sc.dims?.[d.key]?.score;
                      return (
                        <td
                          key={d.key}
                          className={cn("num px-2 py-2.5 text-right", dimTone(v))}
                          title={r.sc.dims?.[d.key]?.why}
                        >
                          {v ?? "-"}
                        </td>
                      );
                    })}
                    <td className="num px-2 py-2.5 text-right text-ink-2">
                      {r.talkPct != null ? `${r.talkPct}%` : "-"}
                    </td>
                    <td className="num px-2 py-2.5 text-right text-ink-2">{r.questions ?? "-"}</td>
                    <td className="px-2 py-2.5 text-center">
                      <Bool v={r.sc.price_discussed} yes="Price discussed" no="No price discussed" />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <Bool v={r.sc.next_step_locked} yes="Next step locked" no="No next step locked" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Phone cards */}
          <div className="flex flex-col gap-2 md:hidden">
            {rows.map((r) => (
              <button
                key={String(r.sc.id)}
                type="button"
                onClick={() => open(r)}
                className="rounded-[14px] border border-hairline bg-surface p-3 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-medium text-ink">{r.meeting.title}</div>
                    <div className="text-[12px] text-ink-3">{shortDate(r.meeting.started_at)}</div>
                  </div>
                  <ScorePill score={r.sc.overall} />
                </div>
                <div className="num mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-2">
                  {dims.map((d) => (
                    <span key={d.key}>
                      {d.label}{" "}
                      <span className={dimTone(r.sc.dims?.[d.key]?.score)}>
                        {r.sc.dims?.[d.key]?.score ?? "-"}
                      </span>
                    </span>
                  ))}
                </div>
                <div className="num mt-1 text-[12px] text-ink-3">
                  Talk {r.talkPct ?? "-"}%, {r.questions ?? 0} questions,{" "}
                  {r.sc.price_discussed ? "price discussed" : "no price"},{" "}
                  {r.sc.next_step_locked ? "next step locked" : "no next step"}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="p-4">
          <SectionLabel>Average score per week</SectionLabel>
          <TrendChart weeks={trend.weeks} series={trend.series} nameOf={(id) => nameOf(id)} />
        </Card>
        <RubricList canEdit={isAdmin} />
      </div>
    </div>
  );
};

ScorecardsPage.path = "/scorecards";
