// Runs the shared meeting pipeline in Node with Claude Code headless as the model.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import type { Embed, PipelineContext } from "../../supabase/functions/_shared/pipeline/types.ts";
import { embedMissing, processMeeting } from "../../supabase/functions/_shared/pipeline/run.ts";
import { claudeCliLlm } from "./claudeCli.ts";
import { APP_URL, helperToken, supabaseEnv } from "./env.ts";

export function adminDb() {
  const { url, serviceKey } = supabaseEnv();
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** gte-small embeddings through the `embed` edge function (Supabase.ai only runs in the edge runtime). */
async function embedBatch(texts: string[]): Promise<number[][]> {
  const { url } = supabaseEnv();
  const res = await fetch(`${url}/functions/v1/embed`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-wispr-token": helperToken() },
    body: JSON.stringify({ texts }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`embed failed: ${body?.message ?? res.status}`);
  return body.embeddings;
}

/** Small batches; on a worker resource limit, wait and retry one text at a time. */
export const embedViaEdge: Embed = async (texts) => {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 3) {
    const slice = texts.slice(i, i + 3);
    try {
      out.push(...(await embedBatch(slice)));
    } catch {
      for (const t of slice) {
        let last: unknown;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            out.push(...(await embedBatch([t])));
            last = null;
            break;
          } catch (e) {
            last = e;
            await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
          }
        }
        if (last) throw last;
      }
    }
  }
  return out;
};

const print = (m: string) => process.stdout.write(`${m}\n`);

/**
 * gte-small on the Mac (scripts/agent-helper/embedder, transformers.js): same model and vectors as Supabase.ai,
 * without loading it into the 2 GB Docker VM. Falls back to the edge function when the embedder is not installed.
 */
export const embedLocalOrEdge: Embed = async (texts) => {
  try {
    // @ts-expect-error plain JS module without types
    const { embedLocal } = await import("./embedder/index.mjs");
    return await embedLocal(texts);
  } catch (e) {
    if (e instanceof Error && /Cannot find (module|package)/.test(e.message)) return embedViaEdge(texts);
    throw e;
  }
};

export function nodeContext(log: (m: string) => void = print): PipelineContext {
  const llm = claudeCliLlm(log);
  // privateLlm: private sessions are analysed with the local Claude CLI only (T22)
  return { db: adminDb(), llm, privateLlm: llm, embed: embedLocalOrEdge, appUrl: APP_URL, log };
}

export async function processOne(meetingId: number, log: (m: string) => void = print, opts: { deep?: boolean } = {}) {
  return processMeeting(nodeContext(log), meetingId, opts);
}

// CLI: node --experimental-strip-types scripts/agent-helper/pipelineNode.ts <meeting_id> [...]
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const embedOnly = process.argv.includes("--embed-missing");
  const deep = process.argv.includes("--deep");
  const ids = process.argv.slice(2).map(Number).filter(Boolean);
  for (const id of ids) {
    if (embedOnly) print(`${id} embedded ${await embedMissing(nodeContext(), id)}`);
    else print(JSON.stringify(await processOne(id, print, { deep })));
  }
}
