// Real attendees (T24): Wispr diarisation often splits one person into several voice labels. The calendar attendees
// and the real people on the participants list say how many people were on the call. Extra generic voices are merged
// into a real attendee instead of becoming new "Speaker N" participants.
import { normalizeName } from "./matching.ts";
import type { ParticipantRow, SpeakerResolution } from "./speakers.ts";

/** Labels and names Wispr invents when it does not know a person. */
export const GENERIC_VOICE = /^(speaker\s*\d+|unknown|guest|participant\s*\d*|spk_?\d+)$/i;

export const isGenericVoice = (label: string | null | undefined) => GENERIC_VOICE.test((label ?? "").trim());

export type ExpectedAttendee = { name: string; email?: string | null };

/** One calendar attendee as Wispr returns it. */
export type CalendarAttendee = { name?: string | null; email?: string | null; response?: string | null; organizer?: boolean | null };

/**
 * Clean the calendar attendee list: no blanks, no generic names, no duplicates (the user often appears twice, as
 * organizer and as attendee). Every copy of the user collapses to one entry named `selfName`.
 */
export function cleanCalendarAttendees(list: CalendarAttendee[] | null | undefined, selfNames: string[], selfName: string): ExpectedAttendee[] {
  const selfNorm = selfNames.map((n) => normalizeName(n)).filter(Boolean);
  const selfFirst = selfNorm.map((n) => n.split(" ")[0]).filter((f) => f.length >= 3);
  const out: ExpectedAttendee[] = [];
  const seen = new Set<string>();
  for (const a of list ?? []) {
    const raw = (a?.name ?? a?.email ?? "").trim();
    if (!raw || isGenericVoice(raw)) continue;
    const key = normalizeName(raw);
    const isSelf = selfNorm.includes(key) || selfFirst.includes(key.split(" ")[0]);
    const name = isSelf ? selfName : raw;
    const k = isSelf ? "__self" : (a?.email ?? "").toLowerCase() || key;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name, email: isSelf ? null : (a?.email ?? null) });
  }
  return out;
}

/** The real people on the call other than the user: not invented voices, not just mentioned. */
export function realOthers(participants: ParticipantRow[], selfSalesId: number): ParticipantRow[] {
  return participants.filter(
    (p) => p.role !== "self" && p.role !== "mentioned" && p.sales_id !== selfSalesId && !isGenericVoice(p.display_name),
  );
}

export type VoicePlan = {
  /** extra voice label -> participant id it belongs to */
  merges: Map<string, number>;
  /** generic voices that could not be tied to one person (no row is created for them) */
  unmapped: string[];
  /** people on the call: the user plus the real attendees */
  expected: number;
  /** distinct voices in the transcript (every label of the user counts once) */
  voices: number;
  /** more voices than people: show the "Check who was on this call" hint */
  exceeds: boolean;
};

const sameFirst = (a: string, b: string) => {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  return x === y || (x.split(" ")[0].length >= 3 && x.split(" ")[0] === y.split(" ")[0]);
};

/**
 * Decide which extra voices belong to which real attendee.
 * `resolutions` come from resolveSpeakers (and the Haiku speaker check, which may have set `name` on a label).
 * `talkPct` is the talk share per label, used to put the loudest voice first.
 */
export function planVoices(
  resolutions: SpeakerResolution[],
  talkPct: Map<string, number>,
  participants: ParticipantRow[],
  selfSalesId: number,
): VoicePlan {
  const others = realOthers(participants, selfSalesId);
  const merges = new Map<string, number>();
  const taken = new Set(resolutions.map((r) => r.participant_id).filter((x): x is number => x != null));
  const extras = resolutions
    .filter((r) => !r.is_self && r.participant_id == null)
    .sort((a, b) => (talkPct.get(b.label) ?? 0) - (talkPct.get(a.label) ?? 0));
  const selfVoices = resolutions.some((r) => r.is_self) ? 1 : 0;

  // 1. the speaker check (or a taught alias) already gave the voice a real name: merge it into that person
  const rest: SpeakerResolution[] = [];
  for (const r of extras) {
    const named = r.name !== r.label ? others.find((p) => sameFirst(p.display_name, r.name)) : undefined;
    if (named) {
      merges.set(r.label, named.id);
      taken.add(named.id);
    } else rest.push(r);
  }

  // 2. generic voices: one real person to give them to, else leave them out (never invent a participant)
  const generic = rest.filter((r) => isGenericVoice(r.label));
  const free = others.filter((p) => !taken.has(p.id));
  // without a voice that is clearly the user, one of the generic voices may be the user: do not guess
  const target = !selfVoices ? null : others.length === 1 ? others[0] : free.length === 1 ? free[0] : null;
  const unmapped: string[] = [];
  for (const r of generic) {
    if (target) merges.set(r.label, target.id);
    else unmapped.push(r.label);
  }

  const expected = 1 + others.length;
  const voices = selfVoices + resolutions.filter((r) => !r.is_self && r.participant_id == null).length + resolutions.filter((r) => !r.is_self && r.participant_id != null).length;
  return { merges, unmapped, expected, voices, exceeds: voices > expected };
}
