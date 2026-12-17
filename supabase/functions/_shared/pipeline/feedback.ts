// T23: what the user told the AI about this meeting ("Feedback for AI" in the Notes tab).
// Added to the extraction context of every analysis and re-analysis of that meeting.
// deno-lint-ignore no-explicit-any
export function feedbackBlock(meeting: Record<string, any>, maxChars = 2000): string {
  const text = String(meeting?.ai_feedback ?? "").trim();
  if (!text) return "";
  const clipped = text.length > maxChars ? `${text.slice(0, maxChars)}...` : text;
  return `Known facts / feedback from the user about this call (they know it best, follow it over your own reading):\n${clipped}`;
}
