import { minutesUntil } from "../shared/dates";

/** "in 42 min", "in 3h 10m", "in 2 days", "now". */
export const startsIn = (iso: string | null | undefined) => {
  const min = minutesUntil(iso);
  if (min == null) return "";
  if (min <= 0) return "now";
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `in ${h}h ${min % 60}m`;
  const d = Math.round(h / 24);
  return `in ${d} day${d === 1 ? "" : "s"}`;
};
