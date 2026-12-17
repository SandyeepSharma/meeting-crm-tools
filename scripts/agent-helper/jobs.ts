// Agent jobs that need Claude Code's MCP connectors: tldraw board drawing (PRD 10.6),
// pushing the pre-call dossier into Wispr notes (PRD 7.5.1) and importing a Wispr share link.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { runClaude } from "./claudeCli.ts";
import { adminDb } from "./pipelineNode.ts";
import { cacheDir, ingestToken, supabaseEnv } from "./env.ts";
import { assembleMeeting, readCache, settingsFile } from "../wispr-sync/sync.ts";

type Json = any;

const COLORS: Record<string, { color: string; fill: string; dash?: string }> = {
  core: { color: "black", fill: "solid" },
  client: { color: "blue", fill: "semi" },
  scope: { color: "violet", fill: "semi" },
  data: { color: "light-blue", fill: "semi" },
  decision: { color: "black", fill: "none" },
  upsell: { color: "green", fill: "semi" },
  promise: { color: "orange", fill: "semi" },
  hesitation: { color: "red", fill: "semi" },
  next: { color: "grey", fill: "none", dash: "dashed" },
};

const safeId = (id: string) => id.replace(/[^A-Za-z0-9:_-]/g, "_");

/** tldraw apply_ops batch for a mind map graph (deterministic, same layout as the in-app map). */
export function mindmapOps(title: string, graph: { nodes: Json[]; edges: Json[] }): Json[] {
  const ops: Json[] = [{ op: "add", kind: "label", id: "title", text: title, at: { x: -200, y: -480 }, size: "l" }];
  for (const n of graph.nodes) {
    const style = COLORS[n.kind] ?? COLORS.scope;
    const isHeader = !String(n.id).includes("-") || n.id === "core";
    ops.push({
      op: "add",
      kind: "box",
      id: safeId(n.id),
      text: n.label,
      at: { x: n.x ?? 0, y: n.y ?? 0 },
      w: n.kind === "core" ? 320 : 240,
      color: style.color,
      fill: style.fill,
      ...(style.dash ? { dash: style.dash } : {}),
      size: isHeader ? "m" : "s",
      font: "sans",
    });
  }
  for (const e of graph.edges) ops.push({ op: "connect", id: safeId(e.id ?? `e-${e.from}-${e.to}`), from: safeId(e.from), to: safeId(e.to) });
  return ops;
}

const TLDRAW_SYSTEM =
  "You operate the tldraw MCP tools exactly as instructed, with the exact arguments given. Do not add, change or explain anything.";

export async function tldrawCreate(meetingId: number, log: (m: string) => void) {
  const db = adminDb();
  const { data: m } = await db.from("meetings").select("id, title, is_private").eq("id", meetingId).single();
  if (!m || m.is_private) throw new Error("Meeting not found");
  const { data: map } = await db.from("mindmaps").select("graph, tldraw_board_url").eq("meeting_id", meetingId).maybeSingle();
  if (!map?.graph) throw new Error("No mind map yet. Process the meeting first.");
  if (map.tldraw_board_url) return { board_url: map.tldraw_board_url as string, graph: map.graph, title: m.title as string };
  const out = await runClaude({
    prompt: `Call mcp__tldraw__create_board with {"name": ${JSON.stringify(`${m.title}: call map`)}}. Then answer with the boardId and url it returned.`,
    model: "haiku",
    agent: true,
    systemPrompt: TLDRAW_SYSTEM,
    jsonSchema: {
      type: "object",
      properties: { board_id: { type: ["string", "null"] }, url: { type: ["string", "null"] }, error: { type: ["string", "null"] } },
      required: ["board_id", "url", "error"],
      additionalProperties: false,
    },
    args: ["--allowedTools", "mcp__tldraw__create_board", "--disallowedTools", "Bash,Write,Edit"],
    timeoutMs: 180000,
  });
  const res = out.structured_output ?? {};
  if (!res.url) {
    throw new Error(
      res.error || "The tldraw MCP is not available to headless Claude Code. Connect tldraw in Claude Code (claude mcp list) and try again.",
    );
  }
  await db.from("mindmaps").update({ tldraw_board_url: res.url }).eq("meeting_id", meetingId);
  log(`tldraw board for meeting ${meetingId}: ${res.url}`);
  return { board_url: res.url as string, graph: map.graph, title: m.title as string };
}

/** Draw the map. The board must be open in the user's browser tab, so retry a few times while they open it. */
export async function tldrawDraw(boardUrl: string, title: string, graph: Json, log: (m: string) => void) {
  const boardId = boardUrl.split("/f/")[1]?.split(/[?#/]/)[0];
  if (!boardId) throw new Error(`Unexpected board url ${boardUrl}`);
  const ops = mindmapOps(title, graph);
  for (let attempt = 1; attempt <= 6; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 1 ? 8000 : 20000));
    const out = await runClaude({
      prompt: `Call mcp__tldraw__apply_ops once with exactly these arguments:\n${JSON.stringify({ boardId, batchKey: `wispr-map-${boardId}`, runId: `wispr-${boardId}`, ops })}\nThen report whether it applied.`,
      model: "haiku",
      agent: true,
      systemPrompt: TLDRAW_SYSTEM,
      jsonSchema: {
        type: "object",
        properties: { applied: { type: "boolean" }, error: { type: ["string", "null"] } },
        required: ["applied", "error"],
        additionalProperties: false,
      },
      args: ["--allowedTools", "mcp__tldraw__apply_ops", "--disallowedTools", "Bash,Write,Edit"],
      timeoutMs: 300000,
    }).catch((e) => ({ structured_output: { applied: false, error: String(e) } }));
    const r = out.structured_output ?? {};
    if (r.applied) {
      log(`tldraw map drawn on ${boardId}`);
      return true;
    }
    log(`tldraw draw attempt ${attempt} failed: ${r.error ?? "unknown"} (is the board open in the browser?)`);
  }
  return false;
}

/** Write the pre-call dossier into the Wispr notes of the meeting (add_to_meeting_notes). */
export async function pushPrep(meetingId: number, log: (m: string) => void) {
  const db = adminDb();
  const { data: m } = await db.from("meetings").select("id, title, external_id, calendar_event_id, is_private").eq("id", meetingId).single();
  if (!m || m.is_private) throw new Error("Meeting not found");
  const { data: d } = await db.from("dossiers").select("content").eq("meeting_id", meetingId).maybeSingle();
  if (!d?.content) throw new Error("Prepare the dossier first");
  const c = d.content;
  const lines = [
    "## Prep from Wispr CRM",
    c.last_call_one_liner ? `Last call: ${c.last_call_one_liner}` : "",
    ...(c.bring_this?.length ? ["**Bring this**", ...c.bring_this.map((x: string) => `- ${x}`)] : []),
    ...(c.since_last_time?.length ? ["**Since last time**", ...c.since_last_time.map((x: Json) => `- ${x.text}`)] : []),
    ...(c.hesitations?.length ? ["**Their hesitations last time**", ...c.hesitations.map((x: string) => `- ${x}`)] : []),
    ...(c.upsell?.length ? ["**Upsell to raise**", ...c.upsell.map((x: string) => `- ${x}`)] : []),
  ].filter(Boolean);
  const text = lines.join("\n").replace(/—/g, ",").slice(0, 15000);
  const target = m.calendar_event_id
    ? `"calendar_id": ${JSON.stringify(m.calendar_event_id)}`
    : m.external_id
      ? `"meeting_id": ${JSON.stringify(m.external_id)}`
      : null;
  const prompt = target
    ? `Call mcp__claude_ai_Wispr_Flow__add_to_meeting_notes with {${target}, "text": ${JSON.stringify(text)}}. Report whether it worked.`
    : `Find the upcoming meeting titled ${JSON.stringify(m.title)} with mcp__claude_ai_Wispr_Flow__list_upcoming_meetings (window_hours 168). If exactly one event matches, call mcp__claude_ai_Wispr_Flow__add_to_meeting_notes with its calendar_id and {"text": ${JSON.stringify(text)}}. If none matches, do not write anything. Report whether it worked.`;
  const out = await runClaude({
    prompt,
    model: "haiku",
    agent: true,
    systemPrompt: "You operate the Wispr Flow tools exactly as instructed. Never write anything other than the given text.",
    jsonSchema: {
      type: "object",
      properties: { ok: { type: "boolean" }, error: { type: ["string", "null"] } },
      required: ["ok", "error"],
      additionalProperties: false,
    },
    args: [
      "--allowedTools",
      "mcp__claude_ai_Wispr_Flow__add_to_meeting_notes,mcp__claude_ai_Wispr_Flow__list_upcoming_meetings",
      "--disallowedTools",
      "Bash,Write,Edit",
    ],
    timeoutMs: 240000,
  });
  const r = out.structured_output ?? {};
  log(`push prep ${meetingId}: ${r.ok ? "ok" : r.error}`);
  if (!r.ok) throw new Error(r.error || "Could not write to Wispr. Is the Wispr Flow connector connected in Claude Code?");
  return { ok: true };
}

/** Mirror a local folder change into Wispr Flow (add_meeting_to_folder / remove_meeting_from_folder). */
export async function wisprFolderSync(meetingIds: string[], folderId: string, add: boolean, log: (m: string) => void) {
  const db = adminDb();
  const { data: rows } = await db.from("meetings").select("external_id, is_private").in("external_id", meetingIds);
  if ((rows ?? []).some((r: Json) => r.is_private)) throw new Error("Private meetings are never synced");
  const tool = add ? "add_meeting_to_folder" : "remove_meeting_from_folder";
  const calls = meetingIds.map((id) => `{"meeting_id": ${JSON.stringify(id)}, "folder_id": ${JSON.stringify(folderId)}}`).join(", ");
  const out = await runClaude({
    prompt: `Call mcp__claude_ai_Wispr_Flow__${tool} once for each of these argument sets: ${calls}. Report whether all calls worked.`,
    model: "haiku",
    agent: true,
    systemPrompt: "You operate the Wispr Flow tools exactly as instructed with the exact arguments given. Do nothing else.",
    jsonSchema: {
      type: "object",
      properties: { ok: { type: "boolean" }, error: { type: ["string", "null"] } },
      required: ["ok", "error"],
      additionalProperties: false,
    },
    args: ["--allowedTools", `mcp__claude_ai_Wispr_Flow__${tool}`, "--disallowedTools", "Bash,Write,Edit"],
    timeoutMs: 240000,
  });
  const r = out.structured_output ?? {};
  log(`wispr folder ${tool} ${meetingIds.length} meeting(s): ${r.ok ? "ok" : r.error}`);
  if (!r.ok) throw new Error(r.error || "Could not update the Wispr folder");
  return { ok: true };
}

/** Import one meeting from a notes.wisprflow.ai share link. */
export async function importShareLink(shareLink: string, log: (m: string) => void) {
  const dir = join(cacheDir(), "raw", `link-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  await runClaude({
    prompt: `Call mcp__claude_ai_Wispr_Flow__resolve_share_link with {"url": ${JSON.stringify(shareLink)}, "view_transcript": {"start_char": 0, "char_limit": 40000}}. If the transcript is truncated, call it again with start_char set to the continuation offset until it is complete. Then reply DONE.`,
    model: "haiku",
    agent: true,
    systemPrompt: "You are a data sync worker. Call the tools exactly as instructed. Reply DONE when finished.",
    args: ["--settings", settingsFile(dir), "--allowedTools", "mcp__claude_ai_Wispr_Flow__resolve_share_link"],
    timeoutMs: 600000,
  });
  const cached = readCache(dir).map((c) => (c.tool === "resolve_share_link" ? { ...c, tool: "get_meeting", input: { ...c.input, meeting_id: "link" } } : c));
  const a = assembleMeeting("link", cached);
  if (!a?.payload?.transcript_text && !a?.payload?.wispr_summary_md) throw new Error("No transcript or notes are shared on that link");
  const meta = cached[0]?.response ?? {};
  const externalId = String(meta.id ?? meta.meeting_id ?? meta.meeting?.id ?? `link-${shareLink.split("/").pop()}`);
  const { url } = supabaseEnv();
  const res = await fetch(`${url}/functions/v1/ingest-meeting`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-wispr-token": ingestToken() },
    body: JSON.stringify({ ...a.payload, external_id: externalId, share_link: shareLink }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.message ?? "ingest failed");
  log(`imported share link as meeting ${body.meeting_id}`);
  return { meeting_id: body.meeting_id };
}
