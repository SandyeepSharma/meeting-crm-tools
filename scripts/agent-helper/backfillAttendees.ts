// Clean up invented "Speaker N" participants on meetings processed before T24 (no AI, no Wispr calls).
// Only the safe case: the user's own voice is in the transcript and exactly one real attendee exists, so every
// extra generic voice is that attendee. Meetings with a hand-edited people list are never touched.
//   node --experimental-strip-types scripts/agent-helper/backfillAttendees.ts [--dry] [ids...]
import { isGenericVoice, planVoices } from "../../supabase/functions/_shared/pipeline/attendees.ts";
import { resolveSpeakers, type ParticipantRow } from "../../supabase/functions/_shared/pipeline/speakers.ts";
import { adminDb } from "./pipelineNode.ts";

const print = (m: string) => process.stdout.write(`${m}\n`);
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const db = adminDb();
const { data: sales } = await db.from("sales").select("id, first_name, last_name, wispr_account_name").order("id");
const owner = (sales ?? []).find((s: any) => s.wispr_account_name) ?? (sales ?? [])[0];
const selfNames = [owner.wispr_account_name, owner.first_name, `${owner.first_name} ${owner.last_name ?? ""}`.trim()].filter(Boolean);
let ids = args.filter((a) => /^\d+$/.test(a)).map(Number);
if (!ids.length) ids = ((await db.from("meetings").select("id").eq("is_private", false).order("id")).data ?? []).map((r: any) => r.id);

for (const id of ids) {
  const { data: m } = await db.from("meetings").select("id, edited_fields, transcript_segments").eq("id", id).single();
  const segs: { speaker: string }[] = m?.transcript_segments ?? [];
  if (!segs.length || (m.edited_fields ?? []).includes("participants")) {
    print(`${id} skipped (${segs.length ? "people list edited by hand" : "no transcript"})`);
    continue;
  }
  const { data: rows } = await db.from("meeting_participants").select("*").eq("meeting_id", id);
  const ghosts = (rows ?? []).filter((p: any) => p.role === "speaker_only" && isGenericVoice(p.display_name) && !p.contact_id);
  if (!ghosts.length) continue;
  const real: ParticipantRow[] = (rows ?? []).filter((p: any) => !ghosts.includes(p));
  const labels = [...new Set(segs.map((s) => s.speaker))];
  const res = resolveSpeakers(labels, real, { sales_id: owner.id, names: selfNames });
  const plan = planVoices([...res.values()], new Map(), real, owner.id);
  const hasSelfVoice = [...res.values()].some((r) => r.is_self);
  if (!hasSelfVoice) {
    print(`${id} left alone: your own voice is not labelled, so the extra voices cannot be placed safely (${plan.voices} voices, ${plan.expected} people)`);
    continue;
  }
  const merged: string[] = [];
  const left: string[] = [];
  for (const g of ghosts) {
    const label = g.speaker_label ?? g.display_name;
    const target = plan.merges.get(label) ?? real.find((p) => p.role !== "self" && p.speaker_label === label)?.id; // or a real person already carries this label
    const t = target ? real.find((p) => p.id === target) : null;
    if (!t) {
      left.push(label);
      continue;
    }
    merged.push(`${label} -> ${t.display_name}`);
    if (dry) continue;
    const row: any = (rows ?? []).find((p: any) => p.id === t.id);
    await db.from("meeting_participants").update({ spoke: true, talk_pct: Math.round(((row.talk_pct ?? 0) + (g.talk_pct ?? 0)) * 10) / 10 }).eq("id", t.id);
    row.talk_pct = (row.talk_pct ?? 0) + (g.talk_pct ?? 0);
    await db.from("meeting_participants").delete().eq("id", g.id);
    const to = t.speaker_label ?? t.display_name;
    for (const s of segs) if (s.speaker === label) s.speaker = to;
  }
  if (merged.length && !dry) await db.from("meetings").update({ transcript_segments: segs }).eq("id", id);
  print(`${id} ${dry ? "would merge" : "merged"}: ${merged.join(", ") || "nothing"}${left.length ? `; left alone: ${left.join(", ")}` : ""}`);
}
process.exit(0);
