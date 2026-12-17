// LLM adapter that runs Claude Code headless (`claude -p`) with the user's subscription.
// Output shape (verified with Claude Code 2.1.339): with --output-format json and --json-schema the
// final JSON has `structured_output` (parsed object) and `result` (the same JSON as text).
import { spawn } from "node:child_process";
import { claudeCommand } from "./platform.ts";
import type { Llm, LlmRequest } from "../../supabase/functions/_shared/pipeline/types.ts";
import { ownerLlm } from "../../supabase/functions/_shared/pipeline/util.ts";
import { parseJsonText } from "../../supabase/functions/_shared/llm/models.ts";

/** How to start Claude Code on this OS: `bin` plus `pre` args (on Windows npm installs, node + cli.js). */
export const CLAUDE = claudeCommand();
export const CLAUDE_BIN = CLAUDE.bin;

let running = 0;
const queue: (() => void)[] = [];
const MAX_PARALLEL = Number(process.env.CLAUDE_MAX_PARALLEL || 2);
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

export type RunClaudeOptions = {
  prompt: string;
  model?: string;
  systemPrompt?: string;
  jsonSchema?: Record<string, unknown>;
  /** extra CLI args, e.g. --allowedTools, --settings */
  args?: string[];
  /** keep MCP servers and tools (agent jobs); default is a plain, tool-less completion */
  agent?: boolean;
  cwd?: string;
  timeoutMs?: number;
};

export function runClaude(opts: RunClaudeOptions): Promise<any> {
  return slot(
    () =>
      new Promise((resolve, reject) => {
        const args = ["-p", "--output-format", "json", "--no-session-persistence"];
        if (opts.model) args.push("--model", opts.model);
        if (opts.systemPrompt) args.push("--system-prompt", opts.systemPrompt);
        if (opts.jsonSchema) args.push("--json-schema", JSON.stringify(opts.jsonSchema));
        if (!opts.agent) args.push("--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands");
        if (opts.args) args.push(...opts.args);
        const child = spawn(CLAUDE.bin, [...CLAUDE.pre, ...args], {
          cwd: opts.cwd ?? process.cwd(),
          windowsHide: true,
          env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: "wispr-crm-helper" },
          stdio: ["pipe", "pipe", "pipe"],
        });
        let out = "";
        let err = "";
        const timer = setTimeout(() => {
          child.kill("SIGTERM");
          reject(new Error(`claude -p timed out after ${Math.round((opts.timeoutMs ?? 600000) / 1000)}s`));
        }, opts.timeoutMs ?? 600000);
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => (err += d));
        child.on("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          let parsed;
          try {
            parsed = JSON.parse(out);
          } catch {
            return reject(new Error(`claude -p exited ${code}: ${(err || out).slice(0, 500)}`));
          }
          if (parsed.is_error || parsed.subtype !== "success") {
            return reject(new Error(`claude -p error: ${String(parsed.result ?? parsed.subtype).slice(0, 500)}`));
          }
          resolve(parsed);
        });
        child.stdin.end(opts.prompt);
      }),
  );
}

/** Pipeline Llm backed by `claude -p`. */
export function claudeCliLlm(log: (m: string) => void = () => {}): Llm {
  return ownerLlm(async (req: LlmRequest) => {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const t0 = Date.now();
        const out = await runClaude({
          prompt: req.prompt,
          model: req.model,
          systemPrompt: req.system,
          jsonSchema: req.schema,
        });
        const u = out.usage ?? {};
        const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        const output = u.output_tokens ?? 0;
        req.onUsage?.({ input, output });
        log(`claude -p ${req.model} ${req.label ?? ""} ${Date.now() - t0}ms in=${input} out=${output} $${(out.total_cost_usd ?? 0).toFixed(4)}`);
        if (!req.schema) return { text: out.result ?? "" };
        if (out.structured_output && typeof out.structured_output === "object") return out.structured_output;
        return parseJsonText(out.result ?? "");
      } catch (e) {
        lastErr = e;
        log(`claude -p ${req.label ?? ""} attempt ${attempt} failed: ${e instanceof Error ? e.message : e}`);
        if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      }
    }
    throw lastErr;
  });
}
