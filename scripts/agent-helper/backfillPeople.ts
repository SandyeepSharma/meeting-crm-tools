// Backfill the People CRM from meetings that were processed before contacts filled themselves (T20).
// One meeting at a time, Haiku only. Usage:
//   node --experimental-strip-types scripts/agent-helper/backfillPeople.ts            (every ready meeting)
//   node --experimental-strip-types scripts/agent-helper/backfillPeople.ts 26 31 32    (only these)
import { backfillMeetingPeople } from "../../supabase/functions/_shared/pipeline/peopleProfile.ts";
import { adminDb, nodeContext } from "./pipelineNode.ts";

const print = (m: string) => process.stdout.write(`${m}\n`);
const ctx = nodeContext(print);
let ids = process.argv.slice(2).map(Number).filter(Boolean);
if (!ids.length) {
  const { data } = await adminDb().from("meetings").select("id").eq("status", "ready").eq("is_private", false).order("started_at", { ascending: true });
  ids = (data ?? []).map((r: { id: number }) => r.id);
}
for (const id of ids) {
  try {
    const r = await backfillMeetingPeople(ctx, id);
    print(`${id} ${JSON.stringify({ ...r, contact_ids: r.contact_ids.length })}`);
  } catch (e) {
    print(`${id} FAILED ${e instanceof Error ? e.message : e}`);
  }
}
process.exit(0);
