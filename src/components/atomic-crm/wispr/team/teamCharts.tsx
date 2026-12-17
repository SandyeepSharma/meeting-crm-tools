// Small charts for the Team list (Momentum pattern): talk ratio ring and skills radar.

export const TalkRing = ({ pct, size = 40 }: { pct: number | null | undefined; size?: number }) => {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={pct == null ? "No talk data" : `Talks ${v}% of the time`}
    >
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hairline)" strokeWidth={3} />
      {pct != null && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={v > 60 ? "var(--warn)" : "var(--accent-ink)"}
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        fontSize={size * 0.26}
        fontWeight={600}
        fill="var(--ink-2)"
      >
        {pct == null ? "-" : `${v}%`}
      </text>
    </svg>
  );
};

export const SkillsRadar = ({
  axes,
  values,
  size = 84,
  scale = 10,
}: {
  axes: { key: string; label: string }[];
  values: Record<string, number>;
  size?: number;
  scale?: number;
}) => {
  const n = axes.length;
  if (n < 3) return <span className="text-[12px] text-ink-3">-</span>;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 6;
  const pt = (i: number, f: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f];
  };
  const ring = (f: number) => axes.map((_, i) => pt(i, f).join(",")).join(" ");
  const has = axes.some((a) => values[a.key] != null);
  const poly = axes
    .map((a, i) => pt(i, Math.max(0, Math.min(1, (values[a.key] ?? 0) / scale))).join(","))
    .join(" ");
  const label = axes
    .map((a) => `${a.label} ${values[a.key] ?? "no data"}`)
    .join(", ");
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Skills: ${label}`}>
      {[0.33, 0.66, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke="var(--hairline)" />
      ))}
      {axes.map((a, i) => {
        const [x, y] = pt(i, 1);
        return <line key={a.key} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--hairline)" />;
      })}
      {has && (
        <polygon
          points={poly}
          fill="var(--accent-ink)"
          fillOpacity={0.14}
          stroke="var(--accent-ink)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        >
          <title>{label}</title>
        </polygon>
      )}
    </svg>
  );
};
