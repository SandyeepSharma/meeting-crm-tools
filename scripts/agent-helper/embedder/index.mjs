// gte-small (384 dims) on the Mac with transformers.js: the same model Supabase.ai runs in edge functions,
// mean pooled and normalised. Used by the agent helper so the local Docker VM never loads the model.
import { pipeline, env } from "@huggingface/transformers";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

env.cacheDir = join(dirname(fileURLToPath(import.meta.url)), ".cache");
let extractor = null;

export async function embedLocal(texts) {
  extractor ??= await pipeline("feature-extraction", "Supabase/gte-small", { dtype: "fp32" });
  const out = [];
  for (const t of texts) {
    const v = await extractor(String(t).slice(0, 2000), { pooling: "mean", normalize: true });
    out.push(Array.from(v.data));
  }
  return out;
}
