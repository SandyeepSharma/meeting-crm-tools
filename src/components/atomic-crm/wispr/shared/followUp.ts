// Follow-up with a reason (T29). contacts.next_follow_up plus next_follow_up_note (why) and
// next_follow_up_meeting_id (the call it came from). Pure helpers, so the rules are tested.

export type FollowUpFields = {
  next_follow_up?: string | null;
  next_follow_up_note?: string | null;
  next_follow_up_meeting_id?: number | string | null;
};

export const setFollowUp = (date: string, note?: string | null, meetingId?: number | string | null) => ({
  next_follow_up: date,
  next_follow_up_note: note?.trim() ? note.trim() : null,
  next_follow_up_meeting_id: meetingId ?? null,
});

export const clearFollowUp = () => ({
  next_follow_up: null,
  next_follow_up_note: null,
  next_follow_up_meeting_id: null,
});

/**
 * Adding a follow-up when one exists: replace it quietly if there is none, it already passed, or the new date is
 * sooner. Otherwise ask first, because the existing one is sooner and still ahead.
 */
export const followUpDecision = (existing: string | null | undefined, next: string, today: string): "set" | "confirm" => {
  const cur = existing?.slice(0, 10);
  if (!cur || cur < today || next <= cur) return "set";
  return "confirm";
};
