// Pure logic for the "Change the app" builder (T25). No I/O here so it can be unit tested.

export type BuilderEvent = { t: number; kind: "info" | "text" | "tool" | "error"; text: string };

/** Tools the builder's Claude Code run may use. No network, no email, no Wispr, no MCP. */
export const ALLOWED_TOOLS = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Bash(npm run typecheck)",
  "Bash(npx eslint:*)",
  "Bash(npx vitest:*)",
  "Bash(git status)",
  "Bash(git diff:*)",
];

export const DISALLOWED_TOOLS = [
  "WebFetch",
  "WebSearch",
  "Task",
  "NotebookEdit",
  "Bash(curl:*)",
  "Bash(wget:*)",
  "Bash(git push:*)",
  "Bash(git remote:*)",
  "Bash(ssh:*)",
  "Bash(scp:*)",
  "Bash(sudo:*)",
  "Bash(rm -rf:*)",
  "mcp__*",
];

export const MODELS = ["sonnet", "opus"] as const;
export type BuilderModel = (typeof MODELS)[number];
export const normalizeModel = (m: unknown): BuilderModel => (m === "opus" ? "opus" : "sonnet");

export const SYSTEM_PROMPT = [
  "You are changing the Wispr CRM web app (React, TypeScript, Tailwind, Supabase) for its owner, the user.",
  "Your working directory is a throwaway git worktree. Only read and edit files inside it.",
  "Read docs/AGENT_BRIEF.md first for the design rules and the code layout, then make the smallest change that does what was asked.",
  "Never use the em dash character in anything you write. Sentence case in the UI.",
  "Do not touch .env files, secrets, supabase/migrations unless the request needs a schema change, or anything outside this folder.",
  "You have no network, email or Wispr access. Do not try to push, deploy or run servers.",
  "When done, run `npm run typecheck` once if you changed TypeScript, fix errors you caused, then reply with a two or three sentence plain summary of what you changed.",
].join("\n");

export function buildClaudeArgs(model: unknown): string[] {
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--model",
    normalizeModel(model),
    "--permission-mode",
    "default",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--system-prompt",
    SYSTEM_PROMPT,
    "--allowedTools",
    ALLOWED_TOOLS.join(","),
    "--disallowedTools",
    DISALLOWED_TOOLS.join(","),
  ];
}

const SECRET_NAME = /(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|COOKIE|SESSION)/i;
const KEEP = new Set(["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "TERM", "NODE_ENV"]);
// Windows needs these for node, git and the claude CLI to start at all (names are case-insensitive there).
const KEEP_WIN = new Set(["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "HOMEDRIVE", "HOMEPATH", "USERNAME"]);

/** Environment for the Claude run: a short allowlist, never anything that looks like a secret. */
export function safeEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    const up = k.toUpperCase();
    if (v == null || !(KEEP.has(k) || up === "PATH" || KEEP_WIN.has(up)) || SECRET_NAME.test(k)) continue;
    out[k] = v;
  }
  out.CLAUDE_CODE_ENTRYPOINT = "wispr-crm-builder";
  return out;
}

export const branchFor = (id: string) => `builder/${id}`;
export const newJobId = (now = new Date()) =>
  now.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);
export const isJobId = (s: unknown): s is string => typeof s === "string" && /^\d{14}-[a-z0-9]{4}$/.test(s);

const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + "..." : s);
const noDash = (s: string) => s.replace(new RegExp(String.raw`\s*${String.fromCharCode(0x2014)}\s*`, "g"), ", ");

function toolLine(name: string, input: Record<string, unknown> = {}): string {
  const file = typeof input.file_path === "string" ? input.file_path : "";
  const short = file.split("/").slice(-3).join("/");
  switch (name) {
    case "Read":
      return `Reading ${short}`;
    case "Edit":
    case "Write":
      return `Editing ${short}`;
    case "Glob":
    case "Grep":
      return `Searching ${String(input.pattern ?? "")}`;
    case "Bash":
      return `Running ${clip(String(input.command ?? ""), 80)}`;
    default:
      return name;
  }
}

/** Turns one line of `claude -p --output-format stream-json` into zero or more progress events. */
export function parseStreamLine(line: string, now = Date.now()): { events: BuilderEvent[]; final?: string; costUsd?: number } {
  let j: any;
  try {
    j = JSON.parse(line);
  } catch {
    return { events: [] };
  }
  const events: BuilderEvent[] = [];
  if (j.type === "assistant" && Array.isArray(j.message?.content)) {
    for (const c of j.message.content) {
      if (c.type === "text" && String(c.text).trim()) events.push({ t: now, kind: "text", text: clip(noDash(String(c.text).trim()), 600) });
      if (c.type === "tool_use") events.push({ t: now, kind: "tool", text: toolLine(c.name, c.input) });
    }
  }
  if (j.type === "result") {
    if (j.is_error || j.subtype !== "success") {
      return { events: [{ t: now, kind: "error", text: clip(String(j.result ?? j.subtype ?? "Claude failed"), 400) }] };
    }
    return { events, final: noDash(String(j.result ?? "")), costUsd: typeof j.total_cost_usd === "number" ? j.total_cost_usd : undefined };
  }
  return { events };
}

export type DiffFile = { path: string; added: number; removed: number; binary?: boolean };

/** Parses `git diff --numstat` output. */
export function parseNumstat(out: string): DiffFile[] {
  return out
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((p) => p.length >= 3)
    .map(([a, r, ...rest]) => ({
      path: rest.join("\t"),
      added: a === "-" ? 0 : Number(a) || 0,
      removed: r === "-" ? 0 : Number(r) || 0,
      binary: a === "-" || undefined,
    }));
}

export const summarizeDiff = (files: DiffFile[]) => ({
  files: files.length,
  added: files.reduce((n, f) => n + f.added, 0),
  removed: files.reduce((n, f) => n + f.removed, 0),
});

/** Paths a change request must never alter (secrets, git internals, the builder itself). */
export const PROTECTED = [/^\.env(\.|$)/, /^\.git\//, /^scripts\/agent-helper\/builder/, /^\.claude\//];
export const protectedTouched = (files: DiffFile[]) =>
  files.filter((f) => PROTECTED.some((re) => re.test(f.path))).map((f) => f.path);
