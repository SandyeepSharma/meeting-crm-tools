// Ingest one Wispr meeting (PRD 10.2), idempotent on external_id, then queue processing.
// Auth: service token (INGEST_TOKEN, or the local stack secret key). Body: the 10.2 payload,
// optionally {"process": false} to skip processing.
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { ingestMeeting, type IngestPayload, validatePayload } from "../_shared/pipeline/ingest.ts";
import { processMeeting } from "../_shared/pipeline/run.ts";
import {
  serviceToken,
  edgePipelineContext,
  hasApiKey,
  helper,
  isServiceToken,
  json,
  jsonError,
} from "../_shared/wisprEdge.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  if (req.method !== "POST") return jsonError(405, "Method not allowed");
  if (!isServiceToken(serviceToken(req))) return jsonError(401, "Unauthorized");

  const body = await req.json().catch(() => null);
  const problem = validatePayload(body);
  if (problem) return jsonError(400, problem);
  const payload = body as IngestPayload & { process?: boolean };

  try {
    const result = await ingestMeeting(supabaseAdmin, payload);
    let queued = false;
    let queue_error: string | null = null;
    if (result.needs_processing && payload.process !== false) {
      if (hasApiKey()) {
        await supabaseAdmin.from("meetings").update({ status: "processing" }).eq("id", result.meeting_id);
        EdgeRuntime.waitUntil(processMeeting(edgePipelineContext(), result.meeting_id));
        queued = true;
      } else {
        try {
          await helper("/process", { meeting_id: result.meeting_id }, 15000);
          queued = true;
        } catch (e) {
          queue_error = e instanceof Error ? e.message : String(e);
        }
      }
    }
    return json({ ...result, queued, queue_error });
  } catch (e) {
    console.error("ingest-meeting failed", e);
    return jsonError(500, e instanceof Error ? e.message : String(e));
  }
});
