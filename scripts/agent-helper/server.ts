// Local agent helper (PRD 10.1, 10.3 "no API key" mode). Runs on the user's Mac and lets the edge
// functions use Claude Code headless (`claude -p`, his subscription) and the claude.ai connectors
// (Wispr Flow, tldraw). Start it with `npm run agent:helper`.
//
// Endpoints (all POST, header `x-wispr-token: <shared token>` or `Authorization: Bearer <token>`):
//   /complete   {model, system, prompt, schema?, maxTokens?}  -> {result}
//   /embed      {texts}                                       -> {embeddings} (gte-small on the Mac)
//   /process    {meeting_id, force?, deep?}                        -> 202 {queued, position}
//   /sync       {since?, limit?, ids?}                        -> 202 {started, run_id}
//   /tldraw     {meeting_id}                                  -> {board_url, started}
//   /push-prep  {meeting_id}                                  -> {ok}
//   /import-link {share_link}                                 -> {meeting_id}
//   /send-notes {meeting_id, mode, resend?}                   -> {sent, skipped?, to}
//   /notes-pdf  {meeting_id}                                  -> {path}
//   /builder    {op: state|start|cancel|apply|discard, ...}   -> "Change the app" chat (T25, see builder.ts)
//   /setup      {step, ...}                                   -> {ok, detail} (first-run wizard, see setup.ts)
//   GET /health                                               -> {ok, queue, syncing}
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { claudeCliLlm } from "./claudeCli.ts";
import { adminDb, embedLocalOrEdge, processOne } from "./pipelineNode.ts";
import { HELPER_PORT, helperToken } from "./env.ts";
import { importShareLink, pushPrep, tldrawCreate, tldrawDraw, wisprFolderSync } from "./jobs.ts";
import { runSync } from "../wispr-sync/sync.ts";
import { savePdfOnly, sendNotes } from "../auto/notesEmail.ts";
import { runSetupStep } from "./setup.ts";
import { builderOp, initBuilder } from "./builder.ts";

const log = (m: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${m}\n`);
const TOKEN = helperToken();
const llm = claudeCliLlm(log);
initBuilder(log);

function authorized(req: IncomingMessage) {
  const h = String(req.headers["x-wispr-token"] ?? "") || String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(h);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

// one pipeline at a time: claude -p is heavy and the Mac has 8GB
const queue: { id: number; force: boolean; deep: boolean }[] = [];
let working: number | null = null;
async function pump() {
  if (working != null) return;
  const next = queue.shift();
  if (!next) return;
  working = next.id;
  try {
    const r = await processOne(next.id, log, { deep: next.deep });
    log(`pipeline ${next.id}: ${JSON.stringify(r)}`);
  } catch (e) {
    log(`pipeline ${next.id} crashed: ${e instanceof Error ? e.message : e}`);
  } finally {
    working = null;
    void pump();
  }
}

let syncing: number | null = null;

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      return send(res, 200, { ok: true, queue: queue.map((q) => q.id), working, syncing });
    }
    if (!authorized(req)) return send(res, 401, { error: "Unauthorized" });
    if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
    const body = await readBody(req);

    switch (req.url) {
      case "/complete": {
        if (!body.system || !body.prompt || !["haiku", "sonnet", "opus"].includes(body.model)) {
          return send(res, 400, { error: "Need model (haiku|sonnet|opus), system and prompt" });
        }
        let usage: { input: number; output: number } | undefined;
        const result = await llm({ ...body, onUsage: (u: { input: number; output: number }) => (usage = u) });
        return send(res, 200, { result, usage });
      }
      case "/embed": {
        const texts = Array.isArray(body.texts) ? body.texts.map(String).slice(0, 64) : [];
        if (!texts.length) return send(res, 400, { error: "texts required" });
        return send(res, 200, { embeddings: await embedLocalOrEdge(texts) });
      }
      case "/process": {
        const id = Number(body.meeting_id);
        if (!id) return send(res, 400, { error: "meeting_id required" });
        if (working !== id && !queue.some((q) => q.id === id)) queue.push({ id, force: !!body.force, deep: !!body.deep });
        void pump();
        return send(res, 202, { queued: true, position: queue.findIndex((q) => q.id === id) + 1 });
      }
      case "/sync": {
        if (syncing) return send(res, 202, { started: true, run_id: syncing, already_running: true });
        const { data, error } = await adminDb().from("sync_runs").insert({ source: "wispr-agent" }).select("id").single();
        if (error) return send(res, 500, { error: error.message });
        syncing = data.id;
        runSync({ ...body, runId: data.id, log })
          .then((r) => log(`sync ${data.id}: ${JSON.stringify({ ...r, errors: r.errors.length })}`))
          .catch((e) => log(`sync ${data.id} failed: ${e}`))
          .finally(() => (syncing = null));
        return send(res, 202, { started: true, run_id: data.id });
      }
      case "/tldraw": {
        const id = Number(body.meeting_id);
        const board = await tldrawCreate(id, log);
        void tldrawDraw(board.board_url, board.title, board.graph, log);
        return send(res, 200, { board_url: board.board_url, started: true });
      }
      case "/push-prep":
        return send(res, 200, await pushPrep(Number(body.meeting_id), log));
      case "/wispr-folder": {
        const ids = Array.isArray(body.meeting_ids) ? body.meeting_ids.map(String).slice(0, 50) : [];
        if (!ids.length || !body.folder_id) return send(res, 400, { error: "meeting_ids and folder_id required" });
        return send(res, 200, await wisprFolderSync(ids, String(body.folder_id), !!body.add, log));
      }
      case "/import-link":
        return send(res, 200, await importShareLink(String(body.share_link ?? ""), log));
      case "/send-notes": {
        const mode = body.mode === "review" ? "review" : "client";
        return send(res, 200, await sendNotes({ meetingId: Number(body.meeting_id), mode, resend: !!body.resend, email: typeof body.email === "string" ? body.email : undefined, log }));
      }
      case "/setup":
        return send(res, 200, await runSetupStep(body));
      case "/builder":
        try {
          return send(res, 200, await builderOp(body, () => working != null || syncing != null));
        } catch (e) {
          return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
        }
      case "/notes-pdf":
        return send(res, 200, await savePdfOnly(Number(body.meeting_id), log));
      default:
        return send(res, 404, { error: "Not found" });
    }
  } catch (e) {
    log(`${req.url} failed: ${e instanceof Error ? e.message : e}`);
    return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

// Docker Desktop forwards host.docker.internal to the Mac's loopback, so 127.0.0.1 is enough.
const HOST = process.env.AGENT_HELPER_HOST || "127.0.0.1";
server.listen(HELPER_PORT, HOST, () => log(`Wispr CRM agent helper on http://${HOST}:${HELPER_PORT}`));
