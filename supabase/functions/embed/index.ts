// Embeddings with Supabase's built-in gte-small (384 dims). Used by Ask and by the Node pipeline.
// Auth: the shared service token, or a signed-in user.
import { serviceToken, embedEdge, getUser, isServiceToken, json, jsonError } from "../_shared/wisprEdge.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  if (req.method !== "POST") return jsonError(405, "Method not allowed");
  if (!isServiceToken(serviceToken(req)) && !(await getUser(req))) return jsonError(401, "Unauthorized");
  const body = await req.json().catch(() => ({}));
  const texts: string[] = Array.isArray(body.texts) ? body.texts : typeof body.text === "string" ? [body.text] : [];
  if (!texts.length || texts.length > 200 || texts.some((t) => typeof t !== "string")) {
    return jsonError(400, "Send texts: string[] (1 to 200)");
  }
  try {
    return json({ embeddings: await embedEdge(texts), model: "gte-small", dims: 384 });
  } catch (e) {
    return jsonError(500, `Embedding failed: ${e instanceof Error ? e.message : e}`);
  }
});
