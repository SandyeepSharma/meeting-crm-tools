#!/usr/bin/env node
// PostToolUse hook for the Wispr sync agent. Claude Code pipes the tool call as JSON on stdin
// ({tool_name, tool_input, tool_response}). We save it verbatim to the cache folder so the sync
// script can rebuild meetings without the model ever re-typing a transcript.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
try {
  const event = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const dir = process.argv[2] || process.env.WISPR_SYNC_CACHE_DIR || join(dirname(fileURLToPath(import.meta.url)), "cache", "raw");
  mkdirSync(dir, { recursive: true });
  const tool = String(event.tool_name || "tool").replace(/^mcp__claude_ai_Wispr_Flow__/, "");
  const name = `${Date.now()}-${process.pid}-${tool}.json`;
  writeFileSync(
    join(dir, name),
    JSON.stringify({ tool, input: event.tool_input ?? null, response: event.tool_response ?? null }),
  );
} catch (e) {
  process.stderr.write(`wispr-sync hook: ${e}\n`);
}
process.exit(0);
