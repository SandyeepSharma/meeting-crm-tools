// "Who was on this call?" (T23): Wispr often invents extra voices. The user names the real people,
// every other speaker label is merged into one of them, and the mapping is learned per label.
import type { Identifier } from "ra-core";

import type { ApplyCtx } from "./meetingChatApply";
import type { MeetingParticipant } from "../types";

export type Attendee = {
  name: string;
  contact_id: Identifier | null;
  /** Label used on the transcript lines for this person. */
  label: string;
  participant?: MeetingParticipant;
  isSelf?: boolean;
};

const lc = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** Every voice label of the call: transcript speakers plus participant labels. */
export const speakerLabels = (ctx: Pick<ApplyCtx, "meeting" | "participants">) => {
  const set = new Set<string>();
  for (const s of ctx.meeting.transcript_segments ?? []) if (s.speaker) set.add(s.speaker);
  for (const p of ctx.participants) if (p.role !== "mentioned") set.add(p.speaker_label ?? p.display_name);
  return [...set];
};

/** A couple of transcript lines said under this label. */
export const sampleFor = (ctx: Pick<ApplyCtx, "meeting">, label: string, n = 2) =>
  (ctx.meeting.transcript_segments ?? [])
    .filter((s) => s.speaker === label)
    .slice(0, n)
    .map((s) => (s.text_en ?? s.text).slice(0, 110))
    .join(" / ");

/** True when `label` is already the label (or name) of one of the attendees. */
export const isAttendeeLabel = (attendees: Attendee[], label: string) =>
  attendees.some((a) => lc(a.label) === lc(label) || lc(a.name) === lc(label));

/** Default target for a stray label: the only other person when there are two, else nothing. */
export const defaultTarget = (attendees: Attendee[]) => {
  const others = attendees.filter((a) => !a.isSelf);
  return others.length === 1 ? others[0].label : "";
};

export async function applyAttendees(
  ctx: ApplyCtx,
  attendees: Attendee[],
  /** stray label -> label of the attendee it becomes */
  mapping: Record<string, string>,
): Promise<string> {
  const { dataProvider, meeting, participants, remember } = ctx;
  const target = (label: string) => attendees.find((a) => lc(a.label) === lc(mapping[label] ?? label));

  // 1. transcript lines
  const segs = meeting.transcript_segments ?? [];
  const nextSegs = segs.map((s) => {
    if (isAttendeeLabel(attendees, s.speaker)) {
      const a = attendees.find((x) => lc(x.label) === lc(s.speaker) || lc(x.name) === lc(s.speaker))!;
      return { ...s, speaker: a.label };
    }
    const t = target(s.speaker);
    return t ? { ...s, speaker: t.label } : s;
  });

  // 2. participants: merge talk share into the target, drop the invented ones, add missing real ones
  const keep = new Set(attendees.map((a) => a.participant?.id).filter((x) => x != null).map(String));
  const extra: Record<string, number> = {};
  for (const p of participants) {
    if (p.role === "mentioned" || keep.has(String(p.id))) continue;
    const t = target(p.speaker_label ?? p.display_name);
    if (t) extra[t.label] = (extra[t.label] ?? 0) + (p.talk_pct ?? 0);
    await dataProvider.delete("meeting_participants", { id: p.id, previousData: p });
  }
  for (const a of attendees) {
    if (a.participant) {
      await dataProvider.update("meeting_participants", {
        id: a.participant.id,
        data: {
          display_name: a.isSelf ? a.participant.display_name : a.name,
          contact_id: a.contact_id ?? a.participant.contact_id,
          spoke: true,
          label_confirmed: true,
          talk_pct: Math.round(((a.participant.talk_pct ?? 0) + (extra[a.label] ?? 0)) * 10) / 10,
        },
        previousData: a.participant,
      });
    } else {
      await dataProvider.create("meeting_participants", {
        data: {
          meeting_id: meeting.id,
          display_name: a.name,
          contact_id: a.contact_id,
          speaker_label: a.label,
          role: "attendee",
          spoke: true,
          talk_pct: extra[a.label] ?? null,
          label_confirmed: true,
        },
      });
    }
  }

  // 3. mark as hand-edited, so re-analysis keeps it
  const edited = Array.from(new Set([...(meeting.edited_fields ?? []), "participants"]));
  await dataProvider.update("meetings", {
    id: meeting.id,
    data: { edited_fields: edited, ...(segs.length ? { transcript_segments: nextSegs } : {}) },
    previousData: meeting,
  });

  // 4. learn it, per label
  for (const [label, to] of Object.entries(mapping)) {
    const t = attendees.find((a) => lc(a.label) === lc(to));
    // generic labels ("Speaker 3") mean different people in every call: keep those to this meeting
    if (t && !t.isSelf && /^(speaker|voice|unknown|guest)\b/i.test(label.trim()))
      await remember("note", `chat:${meeting.id}:who:${lc(label)}`.slice(0, 200), { text: `On "${meeting.title}", the voice "${label}" was ${t.name}.` }, meeting.id);
    else if (t && !t.isSelf) await remember("speaker_alias", label, { contact_id: t.contact_id, name: t.name }, meeting.id);
    else if (t?.isSelf) await remember("note", `chat:${meeting.id}:who:${lc(label)}`.slice(0, 200), { text: `Speaker label "${label}" on "${meeting.title}" was the user.` }, meeting.id);
  }
  await remember(
    "note",
    `chat:${meeting.id}:attendees`,
    { text: `Only ${attendees.map((a) => a.name).join(" and ")} were on the call "${meeting.title}". Extra speaker labels were the same people.` },
    meeting.id,
  );
  return `Merged the extra voices. On this call: ${attendees.map((a) => a.name).join(", ")}`;
}
