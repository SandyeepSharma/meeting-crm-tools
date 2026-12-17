// Date helpers that follow the copy rules (PRD 8.4): "25 Nov", "in 3 days", "13d late".
const DAY = 86400000;

const startOfDay = (d: Date) => {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
};

/** Today as YYYY-MM-DD in the browser's timezone (the user's timezone). */
export const todayIso = (offsetDays = 0) => {
  const d = startOfDay(new Date());
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
};

/** Whole days between a due date and today. Positive means late. */
export const daysLate = (due: string | null | undefined, status?: string) => {
  if (!due || (status && status !== "open")) return 0;
  const diff = Math.round(
    (startOfDay(new Date()).getTime() - startOfDay(new Date(due)).getTime()) / DAY,
  );
  return diff > 0 ? diff : 0;
};

export const daysUntil = (date: string | null | undefined) => {
  if (!date) return null;
  return Math.round(
    (startOfDay(new Date(date)).getTime() - startOfDay(new Date()).getTime()) / DAY,
  );
};

export const shortDate = (date: string | null | undefined) => {
  if (!date) return "";
  const d = new Date(date);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
};

export const timeOfDay = (date: string | null | undefined) =>
  date
    ? new Date(date).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/** "13d late", "today", "tomorrow", "in 3 days", "25 Nov" */
export const dueLabel = (due: string | null | undefined, status?: string) => {
  if (!due) return "No date";
  const late = daysLate(due, status);
  if (late > 0) return `${late}d late`;
  const until = daysUntil(due) ?? 0;
  if (until === 0) return "Today";
  if (until === 1) return "Tomorrow";
  if (until > 1 && until < 7) return `In ${until} days`;
  return shortDate(due);
};

export const relativeTime = (date: string | null | undefined) => {
  if (!date) return "";
  const diff = Date.now() - new Date(date).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return shortDate(date);
};

export const minutesUntil = (date: string | null | undefined) =>
  date ? Math.round((new Date(date).getTime() - Date.now()) / 60000) : null;

export const formatSeconds = (sec: number | null | undefined) => {
  if (sec == null) return "";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

export const greeting = (d = new Date()) => {
  const h = d.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};
