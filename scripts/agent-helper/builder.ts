// "Change the app" builder (T25). Runs Claude Code in a separate git worktree on a new branch,
// shows a preview of that worktree, and only merges into the main working tree when the user clicks Apply.
// Safety: never auto-applies, never pushes, Claude gets no network/email/Wispr/MCP tools and a scrubbed env.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { CLAUDE } from "./claudeCli.ts";
import { groupOpts, IS_WIN, killTree } from "./platform.ts";
import { REPO_ROOT } from "./env.ts";
import {
  buildClaudeArgs,
  branchFor,
  isJobId,
  newJobId,
  normalizeModel,
  parseNumstat,
  parseStreamLine,
  protectedTouched,
  safeEnv,
  summarizeDiff,
  type BuilderEvent,
  type DiffFile,
} from "./builderLogic.ts";

const pexec = promisify(execFile);
export const PREVIEW_PORT = Number(process.env.BUILDER_PREVIEW_PORT || 5180);
const STATE_DIR = resolve(REPO_ROOT, "..", "wispr-crm-builder");
const HISTORY = join(STATE_DIR, "history.json");
const GIT_EMAIL = "builder@meeting-crm.local";
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Meeting CRM builder",
  GIT_AUTHOR_EMAIL: GIT_EMAIL,
  GIT_COMMITTER_NAME: "Meeting CRM builder",
  GIT_COMMITTER_EMAIL: GIT_EMAIL,
};
const COAUTHOR = "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";

type Status = "running" | "checking" | "ready" | "applied" | "discarded" | "failed" | "cancelled";
type Check = { name: string; ok: boolean; detail: string };
export type Job = {
  id: string;
  request: string;
  model: string;
  status: Status;
  createdAt: number;
  endedAt?: number;
  events: BuilderEvent[];
  summary?: string;
  error?: string;
  files: DiffFile[];
  stats?: { files: number; added: number; removed: number };
  checks: Check[];
  previewUrl?: string;
  costUsd?: number;
  restartHints?: string[];
};

const OPEN: Status[] = ["running", "checking", "ready"];
let jobs: Job[] = [];
const procs = new Map<string, { claude?: ChildProcess; vite?: ChildProcess; cancelled?: boolean }>();
let log: (m: string) => void = () => {};

const dirOf = (id: string) => join(STATE_DIR, id);
const save = () => {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(HISTORY, JSON.stringify(jobs.slice(-50), null, 1));
};
const git = (args: string[], cwd = REPO_ROOT, env = GIT_ENV) =>
  pexec("git", args, { cwd, env, maxBuffer: 20 * 1024 * 1024 }).then((r) => r.stdout);
const push = (j: Job, kind: BuilderEvent["kind"], text: string) => {
  j.events.push({ t: Date.now(), kind, text });
  if (j.events.length > 300) j.events.splice(0, j.events.length - 300);
};
const killGroup = (p?: ChildProcess) => killTree(p);

async function removeWorktree(id: string) {
  const p = procs.get(id);
  killGroup(p?.vite);
  killGroup(p?.claude);
  if (p) {
    p.vite = undefined;
    p.claude = undefined;
  }
  const dir = dirOf(id);
  // the node_modules symlink must go first so git never follows it
  const link = join(dir, "node_modules");
  try {
    unlinkSync(link);
  } catch {
    try {
      rmdirSync(link); // a Windows junction
    } catch {
      /* not there */
    }
  }
  await git(["worktree", "remove", "--force", dir]).catch(() => {});
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* already gone */
  }
  await git(["worktree", "prune"]).catch(() => {});
  await git(["branch", "-D", branchFor(id)]).catch(() => {});
}

function runStreaming(cmd: string, args: string[], cwd: string, timeoutMs: number, onLine?: (l: string) => void, proc?: (c: ChildProcess) => void) {
  return new Promise<{ code: number | null; out: string }>((done) => {
    // npm and npx are .cmd shims on Windows, which only start through a shell; their args here are simple paths.
    const shell = IS_WIN && (cmd === "npm" || cmd === "npx");
    const child = spawn(cmd, args, { cwd, env: safeEnv(process.env), stdio: ["pipe", "pipe", "pipe"], ...groupOpts, shell });
    proc?.(child);
    let out = "";
    let buf = "";
    const timer = setTimeout(() => killGroup(child), timeoutMs);
    child.stdout.on("data", (d) => {
      out += d;
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        onLine?.(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => (out += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      done({ code: -1, out: String(e) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (buf) onLine?.(buf);
      done({ code, out });
    });
    child.stdin.end();
  });
}

async function startPreview(j: Job) {
  const dir = dirOf(j.id);
  const p = procs.get(j.id) ?? {};
  procs.set(j.id, p);
  // vite's own entry run with this node: works the same on every OS (node_modules/.bin/vite is a .cmd on Windows)
  const child = spawn(process.execPath, [join(dir, "node_modules/vite/bin/vite.js"), "--port", String(PREVIEW_PORT), "--strictPort", "--host", "127.0.0.1"], {
    cwd: dir,
    env: safeEnv(process.env),
    stdio: "ignore",
    ...groupOpts,
  });
  p.vite = child;
  child.on("close", () => {
    if (p.vite === child) p.vite = undefined;
  });
  j.previewUrl = `http://localhost:${PREVIEW_PORT}/`;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(j.previewUrl);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  push(j, "error", "The preview server did not start in time.");
}

async function finish(j: Job, final: string | undefined, cancelled: boolean, failure?: string) {
  const id = j.id;
  const fail = async (msg: string, status: Status = "failed") => {
    j.status = status;
    j.error = msg;
    j.endedAt = Date.now();
    push(j, "error", msg);
    await removeWorktree(id);
    save();
  };
  if (cancelled) return fail("Cancelled.", "cancelled");
  if (failure) return fail(failure);
  const dir = dirOf(id);
  j.summary = final;
  const base = (await git(["rev-parse", "HEAD"], dir)).trim();
  await git(["add", "-A"], dir);
  const staged = (await git(["diff", "--cached", "--numstat"], dir)).trim();
  if (!staged) return fail("Claude finished without changing any files.");
  j.files = parseNumstat(staged);
  const bad = protectedTouched(j.files);
  if (bad.length) return fail(`Blocked: the change touches protected files (${bad.join(", ")}).`);
  await git(["commit", "--no-verify", "-m", `Builder: ${j.request.slice(0, 70)}\n\n${COAUTHOR}`], dir);
  j.files = parseNumstat(await git(["diff", "--numstat", base, "HEAD"], dir));
  j.stats = summarizeDiff(j.files);
  j.status = "checking";
  save();
  push(j, "info", "Running typecheck and lint.");
  const tc = await runStreaming("npm", ["run", "typecheck"], dir, 300000);
  j.checks.push({ name: "Typecheck", ok: tc.code === 0, detail: tc.code === 0 ? "No errors." : tc.out.split("\n").filter((l) => /error TS/.test(l)).slice(0, 6).join("\n") || tc.out.slice(-400) });
  const lintable = j.files.map((f) => f.path).filter((p) => /\.(ts|tsx)$/.test(p) && existsSync(join(dir, p)));
  if (lintable.length) {
    const lint = await runStreaming("npx", ["eslint", ...lintable], dir, 180000);
    j.checks.push({ name: "Lint", ok: lint.code === 0, detail: lint.code === 0 ? "Clean." : lint.out.slice(-600) });
  }
  const hints: string[] = [];
  if (j.files.some((f) => f.path.startsWith("supabase/functions/"))) hints.push("Edge functions changed: the edge runtime will be restarted on Apply.");
  if (j.files.some((f) => f.path.startsWith("scripts/agent-helper/"))) hints.push("The agent helper changed: restart `npm run agent:helper` after Apply.");
  if (j.files.some((f) => f.path.startsWith("supabase/migrations/") || f.path.startsWith("supabase/schemas/"))) hints.push("Database files changed: the migration is not run for you.");
  j.restartHints = hints;
  push(j, "info", "Starting the preview.");
  await startPreview(j);
  j.status = "ready";
  save();
}

export function initBuilder(logFn: (m: string) => void) {
  log = logFn;
  mkdirSync(STATE_DIR, { recursive: true });
  try {
    jobs = JSON.parse(readFileSync(HISTORY, "utf8"));
  } catch {
    jobs = [];
  }
  for (const j of jobs) {
    if (j.status === "running" || j.status === "checking") {
      j.status = "failed";
      j.error = "The helper restarted while this was running.";
      void removeWorktree(j.id);
    } else if (j.status === "ready") {
      if (existsSync(dirOf(j.id))) void startPreview(j);
      else j.status = "discarded";
    }
  }
  save();
}

const open = () => jobs.find((j) => OPEN.includes(j.status));
const find = (id: unknown) => {
  if (!isJobId(id)) throw new Error("Bad job id");
  const j = jobs.find((x) => x.id === id);
  if (!j) throw new Error("Unknown change request");
  return j;
};
const view = (j: Job, full: boolean) => (full ? j : { ...j, events: [] });

export async function builderOp(body: Record<string, any>, heavyBusy: () => boolean) {
  switch (body.op) {
    case "state": {
      const cur = open() ?? jobs[jobs.length - 1];
      return { current: cur ? view(cur, true) : null, history: jobs.slice().reverse().slice(0, 30).map((j) => view(j, false)), previewPort: PREVIEW_PORT };
    }
    case "start": {
      const request = String(body.request ?? "").trim();
      if (request.length < 5) throw new Error("Describe the change you want.");
      if (request.length > 4000) throw new Error("That request is too long.");
      if (open()) throw new Error("Finish the current change first (Apply or Discard it).");
      if (heavyBusy()) throw new Error("A meeting job is running. Try again when it finishes (the Mac has 8GB).");
      const id = newJobId();
      const j: Job = { id, request, model: normalizeModel(body.model), status: "running", createdAt: Date.now(), events: [], files: [], checks: [] };
      const dir = dirOf(id);
      try {
        await git(["worktree", "add", "-b", branchFor(id), dir, "HEAD"]);
      } catch (e) {
        throw new Error(`Could not create the worktree: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
      }
      symlinkSync(join(REPO_ROOT, "node_modules"), join(dir, "node_modules"), "junction"); // junction: no admin rights needed on Windows
      jobs.push(j);
      push(j, "info", `Worktree ${branchFor(id)} created from the last commit. Your working copy is untouched.`);
      save();
      const p: { claude?: ChildProcess; cancelled?: boolean } = {};
      procs.set(id, p);
      let final: string | undefined;
      let failure: string | undefined;
      void (async () => {
        try {
          const args = buildClaudeArgs(j.model);
          const child = spawn(CLAUDE.bin, [...CLAUDE.pre, ...args], { cwd: dir, env: safeEnv(process.env), stdio: ["pipe", "pipe", "pipe"], ...groupOpts });
          p.claude = child;
          let err = "";
          let buf = "";
          const timer = setTimeout(() => killGroup(child), 15 * 60000);
          child.stdout.on("data", (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf("\n")) >= 0) {
              const r = parseStreamLine(buf.slice(0, i));
              buf = buf.slice(i + 1);
              for (const e of r.events) {
                j.events.push(e);
                if (e.kind === "error") failure = e.text;
              }
              if (r.final !== undefined) final = r.final;
              if (r.costUsd != null) j.costUsd = r.costUsd;
            }
          });
          child.stderr.on("data", (d) => (err += d));
          child.stdin.end(`Change request from the user:\n\n${request}`);
          const code: number | null = await new Promise((r) => {
            child.on("error", () => r(-1));
            child.on("close", r);
          });
          clearTimeout(timer);
          if (!failure && final === undefined && !p.cancelled) failure = `Claude exited with code ${code}. ${err.slice(0, 300)}`;
        } catch (e) {
          failure = e instanceof Error ? e.message : String(e);
        }
        try {
          await finish(j, final, !!p.cancelled, failure);
        } catch (e) {
          log(`builder ${id} finish failed: ${e instanceof Error ? e.message : e}`);
          j.status = "failed";
          j.error = e instanceof Error ? e.message : String(e);
          await removeWorktree(id);
          save();
        }
      })();
      return { id };
    }
    case "cancel": {
      const j = find(body.id);
      if (j.status !== "running") throw new Error("Nothing to cancel.");
      const p = procs.get(j.id);
      if (p) p.cancelled = true;
      killGroup(p?.claude);
      return { ok: true };
    }
    case "discard": {
      const j = find(body.id);
      if (j.status !== "ready") throw new Error("Only a finished change can be discarded.");
      await removeWorktree(j.id);
      j.status = "discarded";
      j.endedAt = Date.now();
      j.previewUrl = undefined;
      push(j, "info", "Discarded. The worktree and branch were removed.");
      save();
      return { ok: true };
    }
    case "apply": {
      const j = find(body.id);
      if (j.status !== "ready") throw new Error("This change is not ready to apply.");
      const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
      if (branch !== "main") throw new Error(`The working copy is on ${branch}, not main. Switch to main first.`);
      killGroup(procs.get(j.id)?.vite);
      try {
        await git(["merge", "--no-ff", "-m", `Builder: ${j.request.slice(0, 70)}\n\n${COAUTHOR}`, branchFor(j.id)]);
      } catch (e) {
        await git(["merge", "--abort"]).catch(() => {});
        await startPreview(j);
        throw new Error(`Merge failed, nothing was changed: ${e instanceof Error ? e.message.split("\n").slice(0, 3).join(" ").slice(0, 300) : e}`);
      }
      await removeWorktree(j.id);
      j.status = "applied";
      j.endedAt = Date.now();
      j.previewUrl = undefined;
      push(j, "info", "Applied: merged into main in your working copy. Nothing was pushed.");
      if (j.files.some((f) => f.path.startsWith("supabase/functions/"))) {
        pexec("docker", ["restart", "supabase_edge_runtime_atomic-crm-demo"]).catch(() => {});
        push(j, "info", "Restarting the edge runtime.");
      }
      save();
      return { ok: true, restartHints: j.restartHints ?? [] };
    }
    default:
      throw new Error("Unknown builder op");
  }
}
