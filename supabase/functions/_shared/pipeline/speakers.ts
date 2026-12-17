// Speaker resolution (PRD 10.3 step 3): map transcript labels to participants and to the CRM user.
import { jaroWinkler, normalizeName } from "./matching.ts";

export type ParticipantRow = {
  id: number;
  display_name: string;
  speaker_label: string | null;
  contact_id: number | null;
  sales_id: number | null;
  role: string | null;
  label_confirmed?: boolean;
};

export type SelfInfo = { sales_id: number; names: string[] };

/** What the user taught (memory.ts Aliases): labels that mean the user, and labels linked to a contact. */
export type SpeakerAliases = {
  self: string[];
  speakers: Record<string, { contact_id: number | null; name: string }>;
};

export type SpeakerResolution = {
  label: string;
  name: string;
  participant_id: number | null;
  contact_id: number | null;
  sales_id: number | null;
  is_self: boolean;
  confidence: "high" | "medium" | "low";
};

const GENERIC = /^(speaker\s*\d+|unknown|guest|participant\s*\d*|spk_?\d+)$/i;

const similar = (a: string, b: string) => {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const fx = x.split(" ")[0];
  const fy = y.split(" ")[0];
  if (fx.length >= 3 && fx === fy) return 0.93;
  return jaroWinkler(x, y);
};

export function resolveSpeakers(
  labels: string[],
  participants: ParticipantRow[],
  self: SelfInfo,
  aliases?: SpeakerAliases,
): Map<string, SpeakerResolution> {
  const out = new Map<string, SpeakerResolution>();
  const unique = [...new Set(labels)];
  const selfParticipant = participants.find((p) => p.role === "self" || p.sales_id === self.sales_id) ?? null;

  // Every label that is plainly you ("the user", "the user", the Wispr account name, "You") maps to the one self
  // participant. If none is exact, the closest fuzzy match to your names (the Wispr account name wins ties) is you.
  const selfNorm = [...self.names.filter(Boolean).map((n) => normalizeName(n)), ...(aliases?.self ?? [])];
  const selfFirst = selfNorm.map((n) => n.split(" ")[0]).filter((f) => f.length >= 3);
  const isExactSelf = (label: string) => {
    const x = normalizeName(label);
    return x === "you" || selfNorm.includes(x) || selfFirst.includes(x);
  };
  const selfLabels = new Set<string>();
  for (const label of unique) {
    if (participants.some((p) => p.label_confirmed && p.speaker_label === label)) continue;
    if (isExactSelf(label)) selfLabels.add(label);
  }
  if (!selfLabels.size) {
    let selfScore = 0;
    let selfLabel: string | null = null;
    for (const label of unique) {
      if (participants.some((p) => p.label_confirmed && p.speaker_label === label)) continue;
      const score = Math.max(0, ...self.names.filter(Boolean).map((n) => similar(label, n)));
      if (score >= 0.92 && score > selfScore) {
        selfScore = score;
        selfLabel = label;
      }
    }
    if (selfLabel) selfLabels.add(selfLabel);
  }

  for (const label of unique) {
    // a label the user confirmed wins
    const confirmed = participants.find((p) => p.label_confirmed && p.speaker_label === label);
    if (confirmed) {
      out.set(label, {
        label,
        name: confirmed.display_name,
        participant_id: confirmed.id,
        contact_id: confirmed.contact_id,
        sales_id: confirmed.sales_id,
        is_self: confirmed.sales_id === self.sales_id || confirmed.role === "self",
        confidence: "high",
      });
      continue;
    }
    if (selfLabels.has(label)) {
      out.set(label, {
        label,
        name: selfParticipant?.display_name ?? self.names[self.names.length - 1] ?? label,
        participant_id: selfParticipant?.id ?? null,
        contact_id: null,
        sales_id: self.sales_id,
        is_self: true,
        confidence: "high",
      });
      continue;
    }
    // a label the user linked before resolves in code
    const taught = aliases?.speakers[normalizeName(label)];
    if (taught) {
      const known =
        participants.find((p) => p.role !== "self" && taught.contact_id != null && p.contact_id === taught.contact_id) ??
        participants.find((p) => p.role !== "self" && similar(p.display_name, taught.name) >= 0.9);
      out.set(label, {
        label,
        name: taught.name,
        participant_id: known?.id ?? null,
        contact_id: taught.contact_id ?? known?.contact_id ?? null,
        sales_id: null,
        is_self: false,
        confidence: "high",
      });
      continue;
    }
    let best: ParticipantRow | null = null;
    let bestScore = 0;
    for (const p of participants) {
      if (p.role === "self") continue;
      const score = Math.max(similar(label, p.display_name), p.speaker_label ? similar(label, p.speaker_label) : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best && bestScore >= 0.9) {
      out.set(label, {
        label,
        name: best.display_name,
        participant_id: best.id,
        contact_id: best.contact_id,
        sales_id: best.sales_id,
        is_self: false,
        confidence: "high",
      });
      continue;
    }
    out.set(label, {
      label,
      name: label,
      participant_id: null,
      contact_id: null,
      sales_id: null,
      is_self: false,
      confidence: GENERIC.test(label.trim()) ? "low" : "medium",
    });
  }

  // Two voices, one is you, one attendee: the unknown voice is that attendee.
  const unresolved = [...out.values()].filter((r) => !r.is_self && r.participant_id == null);
  const others = participants.filter((p) => p.role !== "self" && p.sales_id !== self.sales_id);
  const resolvedOtherIds = new Set([...out.values()].map((r) => r.participant_id).filter(Boolean));
  const free = others.filter((p) => !resolvedOtherIds.has(p.id));
  if (unresolved.length === 1 && free.length === 1) {
    const r = unresolved[0];
    out.set(r.label, {
      ...r,
      name: free[0].display_name,
      participant_id: free[0].id,
      contact_id: free[0].contact_id,
      sales_id: free[0].sales_id,
      confidence: "medium",
    });
  }
  return out;
}
