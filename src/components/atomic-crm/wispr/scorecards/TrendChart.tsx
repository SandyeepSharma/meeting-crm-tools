// Weekly trend of the overall score per member (PRD 7.14). Plain SVG; lines draw themselves.
import { shortDate } from "../shared/dates";
import type { TrendSeries } from "./scoreUtils";

// Members are told apart by grey tone and dash, not hue: colour is kept for meaning.
const STROKES = ["var(--accent-ink)", "var(--ink-3)", "var(--ink-2)", "var(--ink-3)", "var(--ink-2)"];
const DASHES = [undefined, undefined, "6 4", "2 3", "8 3 2 3"];

export const TrendChart = ({
  weeks,
  series,
  nameOf,
  height = 200,
}: {
  weeks: string[];
  series: TrendSeries[];
  nameOf: (ownerId: string) => string;
  height?: number;
}) => {
  const W = 640;
  const H = height;
  const L = 30;
  const R = 12;
  const T = 12;
  const B = 26;
  const x = (w: string) => {
    const i = weeks.indexOf(w);
    return weeks.length <= 1 ? (L + W - R) / 2 : L + (i / (weeks.length - 1)) * (W - L - R);
  };
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  if (!weeks.length)
    return <p className="text-[12.5px] text-ink-3">No scored calls yet.</p>;
  const labelEvery = Math.max(1, Math.ceil(weeks.length / 6));
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="Average call score per week"
      >
        {[0, 50, 70, 100].map((v) => (
          <g key={v}>
            <line
              x1={L}
              x2={W - R}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--hairline)"
              strokeDasharray={v === 70 ? "3 4" : undefined}
            />
            <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--ink-3)">
              {v}
            </text>
          </g>
        ))}
        {weeks.map((w, i) =>
          i % labelEvery === 0 || i === weeks.length - 1 ? (
            <text
              key={w}
              x={x(w)}
              y={H - 8}
              textAnchor={weeks.length === 1 ? "middle" : i === 0 ? "start" : i === weeks.length - 1 ? "end" : "middle"}
              fontSize="10"
              fill="var(--ink-3)"
            >
              {shortDate(w)}
            </text>
          ) : null,
        )}
        {series.map((s, si) => {
          const d = s.points
            .map((p, i) => `${i ? "L" : "M"}${x(p.week).toFixed(1)},${y(p.avg).toFixed(1)}`)
            .join("");
          const stroke = STROKES[si % STROKES.length];
          return (
            <g key={s.ownerId}>
              {s.points.length > 1 && (
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pathLength={DASHES[si % DASHES.length] ? undefined : 1000}
                  className={DASHES[si % DASHES.length] ? "rise-in" : "draw-in"}
                  strokeDasharray={DASHES[si % DASHES.length]}
                />
              )}
              {s.points.map((p, i) => (
                <circle
                  key={p.week}
                  cx={x(p.week)}
                  cy={y(p.avg)}
                  r={3.5}
                  fill="var(--surface)"
                  stroke={stroke}
                  strokeWidth={2}
                  className="rise-in"
                  style={{ animationDelay: `${300 + i * 60}ms` }}
                >
                  <title>
                    {`${nameOf(s.ownerId)}, week of ${shortDate(p.week)}: ${p.avg} (${p.n} call${p.n === 1 ? "" : "s"})`}
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 text-[11.5px] text-ink-3">
        {series.map((s, si) => (
          <span key={s.ownerId} className="inline-flex items-center gap-1.5">
            <svg width="14" height="4" aria-hidden>
              <line
                x1="0"
                x2="14"
                y1="2"
                y2="2"
                stroke={STROKES[si % STROKES.length]}
                strokeWidth={2}
                strokeDasharray={DASHES[si % DASHES.length]}
              />
            </svg>
            {nameOf(s.ownerId)}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0 w-3 border-t border-dashed border-ink-3" /> 70, a good call
        </span>
      </div>
    </div>
  );
};
