// Scorecard (PRD 7.5.4), matching the prototype's scorecard: mood line, moments, talk bar,
// stats, dimension bars, hesitations, coaching and one question to think about.
import { HelpCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

import { useGetOne } from "ra-core";
import { formatSeconds, shortDate } from "../../shared/dates";
import { EmptyState, ScorePill } from "../../shared/ui";
import type {
  Meeting,
  MeetingParticipant,
  Scorecard,
  ScorecardMoment,
  ScorecardRubric,
} from "../../types";
import { resolveTalk, type MeetingTab } from "../meetingUtils";
import type { MeetingData } from "../useMeetingData";

type GoTab = (t: MeetingTab, extra?: Record<string, string>) => void;

const isBad = (m: ScorecardMoment) =>
  m.sentiment < 0 || ["hesitation", "objection", "anger"].includes(m.kind);

const DIM_LABELS: Record<string, string> = {
  discovery: "Discovery",
  next_steps: "Next steps",
  pricing: "Pricing",
  rapport: "Rapport",
  interest: "Client interest",
  client_interest: "Client interest",
};

export const ScorecardTab = ({
  meeting,
  data,
  goTab,
}: {
  meeting: Meeting;
  data: MeetingData;
  goTab: GoTab;
}) => {
  const sc = data.scorecard;
  if (data.isPending) return null;
  if (!sc)
    return (
      <EmptyState
        title="No scorecard yet"
        body="The call is scored once it is processed: mood through the call, talk time, questions and coaching."
      />
    );
  return (
    <ScorecardView
      sc={sc}
      moments={data.moments}
      meeting={meeting}
      goTab={goTab}
      participants={data.participants}
    />
  );
};

const ScorecardView = ({
  sc,
  moments,
  meeting,
  goTab,
  participants,
}: {
  participants: MeetingParticipant[];
  sc: Scorecard;
  moments: ScorecardMoment[];
  meeting: Meeting;
  goTab: GoTab;
}) => {
  const { data: rubricRow } = useGetOne<ScorecardRubric>(
    "scorecard_rubrics",
    { id: sc.rubric_id! },
    { enabled: sc.rubric_id != null },
  );
  const rubric = rubricRow?.criteria;
  const minutes = Math.max(
    meeting.duration_min ?? 0,
    Math.ceil((moments[moments.length - 1]?.t_sec ?? 0) / 60),
    1,
  );
  const talk = resolveTalk(sc.talk, participants);
  const self = talk.find((t) => t.is_self);
  const questions = sc.questions_by_owner ?? self?.questions ?? null;
  const qpm = questions != null ? (questions / minutes).toFixed(1) : null;
  const mono = sc.longest_monologue_sec ?? self?.longest_monologue_sec ?? null;
  const dims = Object.entries(sc.dims ?? {});
  const labelFor = (k: string) =>
    rubric?.find((r) => r.key === k)?.label ??
    DIM_LABELS[k] ??
    k.replace(/_/g, " ");
  const team = talk.filter(
    (t) => t.questions != null || t.filler_per_min != null,
  );

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title text-ink">
            Client mood through the call
          </h2>
          <span className="flex items-center gap-2 text-[12px] text-ink-3">
            Overall <ScorePill score={sc.overall} className="h-6 text-[12px]" />
          </span>
        </div>
        {moments.length > 1 ? (
          <MoodLine moments={moments} minutes={minutes} goTab={goTab} />
        ) : (
          <p className="text-[13px] text-ink-3">
            Not enough moments to draw the mood line.
          </p>
        )}
        <ul className="flex flex-col">
          {moments.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => goTab("transcript", momentJump(m))}
                className="grid w-full grid-cols-[3.2em_7.5em_minmax(0,1fr)] items-start gap-2 border-b border-hairline py-2 text-left text-[13px] cursor-pointer hover:bg-hover max-sm:grid-cols-[3em_minmax(0,1fr)]"
                title={m.evidence_quote ?? undefined}
              >
                <span className="num pt-0.5 text-ink-3">
                  {formatSeconds(m.t_sec)}
                </span>
                <span className="max-sm:hidden">
                  <span
                    className={cn(
                      "inline-flex h-5 items-center rounded-full border px-2 text-[11.5px]",
                      isBad(m)
                        ? "border-brand-red text-brand-red"
                        : "border-border text-ink-2",
                    )}
                  >
                    {m.kind}
                  </span>
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-ink">{m.note}</span>
                  {m.evidence_quote && (
                    <span className="text-[12px] italic text-ink-3">
                      "{m.evidence_quote}"
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <section className="flex flex-col gap-2">
          <h3 className="section-title text-ink">Talk time</h3>
          <TalkBar talk={talk} />
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat value={questions ?? "None"} label="your questions" />
          <Stat value={qpm ?? "None"} label="questions per min" />
          <Stat
            value={mono != null ? `${(mono / 60).toFixed(1)} min` : "None"}
            label="longest monologue"
          />
          <Stat
            value={sc.next_step_locked ? "Yes" : "No"}
            label={
              sc.next_step_locked && sc.next_step_date
                ? `next step, ${shortDate(sc.next_step_date)}`
                : "next step locked"
            }
            tone={sc.next_step_locked ? undefined : "red"}
          />
          <Stat
            value={sc.price_discussed ? "Yes" : "No"}
            label="price discussed"
            tone={sc.price_discussed ? undefined : "red"}
          />
        </section>

        <section className="flex flex-col gap-2.5">
          <h3 className="section-title text-ink">Scores</h3>
          {dims.map(([k, v], i) => (
            <div key={k} className="flex flex-col gap-1">
              <div className="grid grid-cols-[8em_minmax(0,1fr)_2em] items-center gap-3 text-[13px]">
                <span className="text-ink">{labelFor(k)}</span>
                <span className="h-2.5 overflow-hidden rounded-[2px] bg-hairline">
                  <span
                    className={cn(
                      "block h-full rounded-[2px]",
                      v.score < 5 ? "bg-brand-red" : "bg-ink",
                    )}
                    style={{
                      width: `${v.score * 10}%`,
                      animationDelay: `${i * 35}ms`,
                    }}
                  />
                </span>
                <b className="num text-right font-semibold text-ink">
                  {v.score}
                </b>
              </div>
              {v.why && (
                <p className="pl-[calc(8em+12px)] text-[11.5px] leading-snug text-ink-3 max-sm:pl-0">
                  {v.why}
                </p>
              )}
            </div>
          ))}
        </section>

        {sc.hesitations?.length ? (
          <section className="flex flex-col gap-2">
            <h3 className="section-title text-ink">Where they hesitated</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[13.5px] text-ink marker:text-brand-red">
              {sc.hesitations.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {sc.coaching?.length ? (
          <section className="flex flex-col gap-2">
            <h3 className="section-title text-ink">Coaching</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-relaxed text-ink">
              {sc.coaching.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {sc.reflection_question && (
          <section className="rounded-[12px] border border-hairline bg-hover p-4">
            <div className="eyebrow mb-1.5 flex items-center gap-1.5">
              <HelpCircle className="size-3" /> One question before the next
              call
            </div>
            <p className="text-[14px] font-medium leading-snug text-ink">
              {sc.reflection_question}
            </p>
          </section>
        )}

        {team.length > 1 && (
          <section className="flex flex-col gap-2">
            <h3 className="section-title text-ink">Per speaker</h3>
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left">
                  {[
                    "Speaker",
                    "Talk",
                    "Questions",
                    "Longest",
                    "Fillers/min",
                  ].map((h) => (
                    <th key={h} className="eyebrow pb-1 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {team.map((t) => (
                  <tr key={t.speaker} className="num border-t border-hairline">
                    <td className="py-1.5 text-ink">{t.name}</td>
                    <td>{t.pct}%</td>
                    <td>{t.questions ?? ""}</td>
                    <td>
                      {t.longest_monologue_sec != null
                        ? formatSeconds(t.longest_monologue_sec)
                        : ""}
                    </td>
                    <td>{t.filler_per_min ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
};

const Stat = ({
  value,
  label,
  tone,
}: {
  value: string | number;
  label: string;
  tone?: "red";
}) => (
  <div className="border-t-2 border-ink pt-1.5">
    <div
      className={cn(
        "kpi text-[24px] leading-tight",
        tone === "red" ? "text-brand-red" : "text-ink",
      )}
    >
      {value}
    </div>
    <div className="text-[12px] text-ink-3">{label}</div>
  </div>
);

/** URL extras for a moment: its second, plus the quote for transcripts without timestamps. */
const momentJump = (m: ScorecardMoment): Record<string, string> => ({
  t: String(m.t_sec),
  ...(m.evidence_quote ? { q: m.evidence_quote } : {}),
});

export const TalkBar = ({
  talk,
}: {
  talk: (NonNullable<Scorecard["talk"]>[number] & { name?: string })[];
}) => {
  if (!talk.length)
    return <p className="text-[12.5px] text-ink-3">No talk data.</p>;
  const sorted = [...talk].sort(
    (a, b) => Number(b.is_self ?? false) - Number(a.is_self ?? false),
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-8 overflow-hidden rounded-[6px] text-[12.5px] font-semibold">
        {sorted.map((t, i) => (
          <span
            key={(t.name ?? t.speaker) + i}
            className={cn(
              "flex min-w-0 items-center justify-center overflow-hidden whitespace-nowrap px-1.5 text-[12px]",
              t.is_self
                ? "bg-accent-ink text-page"
                : i % 2
                  ? "bg-ink-2 text-page"
                  : "bg-ink text-page",
            )}
            style={{ width: `${t.pct}%` }}
            title={`${t.name ?? (t.is_self ? "You" : t.speaker)} ${t.pct}%`}
          >
            <span className="truncate">{t.pct}%</span>
          </span>
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
        {sorted.map((t, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span
              className={cn(
                "size-2 rounded-full",
                t.is_self ? "bg-accent-ink" : i % 2 ? "bg-ink-2" : "bg-ink",
              )}
            />
            {t.name ?? (t.is_self ? "You" : t.speaker)}{" "}
            <span className="num text-ink-3">{t.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** x = minutes, y = sentiment -2..2; red dots on bad moments, the lowest point annotated. */
export const MoodLine = ({
  moments,
  minutes,
  goTab,
}: {
  moments: ScorecardMoment[];
  minutes: number;
  goTab?: GoTab;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const H = 240;
  const L = 34;
  const R = 16;
  const T = 16;
  const B = 30;
  const x = (sec: number) => L + (sec / 60 / minutes) * (W - L - R);
  const y = (v: number) => T + ((2 - v) / 4) * (H - T - B);
  const path = moments
    .map(
      (m, i) =>
        `${i ? "L" : "M"}${x(m.t_sec).toFixed(1)},${y(m.sentiment).toFixed(1)}`,
    )
    .join("");
  const low = moments.reduce(
    (a, m) => (m.sentiment < a.sentiment ? m : a),
    moments[0],
  );
  const ticks = [0, Math.round(minutes / 2), minutes];
  const annX = Math.max(L, Math.min(x(low.t_sec) - 20, W - 230));
  const annY =
    low.sentiment <= -1 ? y(low.sentiment) + 22 : y(low.sentiment) + 22;
  return (
    <div ref={ref} className="relative h-[240px] w-full">
      {W > 0 && (
        <svg
          width={W}
          height={H}
          role="img"
          aria-label="Client mood through the call"
          className="absolute inset-0"
        >
          {[2, 1, 0, -1, -2].map((v) => (
            <g key={v}>
              <line
                x1={L}
                x2={W - R}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--hairline)"
                strokeWidth={v === 0 ? 1.2 : 1}
                strokeDasharray={v === 0 ? undefined : "2 4"}
                style={v === 0 ? { stroke: "var(--border)" } : undefined}
              />
              <text
                x={L - 8}
                y={y(v) + 4}
                textAnchor="end"
                className="fill-ink-3 text-[11px]"
              >
                {v > 0 ? `+${v}` : v}
              </text>
            </g>
          ))}
          <path
            d={path}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={2}
            strokeLinejoin="round"
            pathLength={1000}
            className="draw-in"
          />
          {moments.map((m, i) => (
            <circle
              key={m.id}
              cx={x(m.t_sec)}
              cy={y(m.sentiment)}
              r={goTab ? 7 : 5.5}
              fill={isBad(m) ? "var(--brand-red)" : "var(--ink)"}
              stroke="var(--surface)"
              strokeWidth={2}
              className={cn(
                "rise-in",
                goTab && "cursor-pointer hover:stroke-ink-3",
              )}
              style={{ animationDelay: `${300 + i * 35}ms` }}
              onClick={
                goTab ? () => goTab("transcript", momentJump(m)) : undefined
              }
            >
              <title>{`${formatSeconds(m.t_sec)} ${m.kind}: ${m.note ?? ""}`}</title>
            </circle>
          ))}
          {ticks.map((mi, i) => (
            <text
              key={i}
              x={L + (mi / minutes) * (W - L - R)}
              y={H - 8}
              textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
              className="fill-ink-3 text-[11px]"
            >
              {mi} min
            </text>
          ))}
          {W > 420 && (
            <text
              x={annX}
              y={Math.min(annY, H - B - 4)}
              className="fill-ink text-[12px]"
              style={{
                paintOrder: "stroke",
                stroke: "var(--page)",
                strokeWidth: 4,
              }}
            >
              {`Low point: ${(low.note ?? low.kind).slice(0, 38)}`}
            </text>
          )}
        </svg>
      )}
    </div>
  );
};
