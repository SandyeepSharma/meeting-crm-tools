// Natural language due dates for new action items (PRD 7.3).
import * as chrono from "chrono-node";

/** Parse "next Friday", "in 3 days", "Dec 13" into a due timestamp (18:00 local, like the seed). */
export const parseDue = (phrase: string, ref = new Date()) => {
  if (!phrase.trim()) return null;
  const d = chrono.parseDate(phrase, ref, { forwardDate: true });
  if (!d) return null;
  const due = new Date(d);
  due.setHours(18, 0, 0, 0);
  return due;
};
