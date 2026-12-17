// Small cross-platform helpers (macOS, Linux, Windows) for the local scripts.
// Everything that differs per OS lives here: log folders, opening a URL or app, running npm/npx,
// finding the claude CLI and stopping a process with its children.
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

export const IS_WIN = process.platform === "win32";
export const IS_MAC = process.platform === "darwin";
export const IS_LINUX = process.platform === "linux";

/**
 * Options for running npm, npx and other .cmd shims. On Windows they are batch files, which Node only
 * starts through a shell (CVE-2024-27980). Only pass simple arguments (no quotes or user text) with these.
 */
export const shimOpts = IS_WIN ? ({ shell: true, windowsHide: true } as const) : ({} as const);

/** Where this app writes its logs: ~/Library/Logs, %LOCALAPPDATA%\meeting-crm\logs, or ~/.local/state/meeting-crm. */
export function logDir(): string {
  const dir = IS_MAC
    ? join(homedir(), "Library/Logs")
    : IS_WIN
      ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "meeting-crm", "logs")
      : join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "meeting-crm");
  mkdirSync(dir, { recursive: true });
  return dir;
}
export const logFile = (name: string) => join(logDir(), name);

/** Open a web page in the default browser. */
export function openUrl(url: string) {
  if (IS_MAC) execFileSync("open", [url]);
  // `start` is a cmd builtin; the empty "" is the window title so a quoted URL is not taken as one.
  else if (IS_WIN) execFileSync("cmd.exe", ["/d", "/c", "start", '""', url.replace(/&/g, "^&")], { windowsHide: true });
  else execFileSync("xdg-open", [url], { stdio: "ignore" });
}

/** Open a desktop app by name (Wispr Flow). */
export function openApp(name: string) {
  if (IS_MAC) {
    execFileSync("open", ["-a", name]);
    return;
  }
  if (IS_WIN) {
    // Installed apps register a Start menu entry; launch it by display name through its AppID.
    const q = name.replace(/'/g, "''");
    const ps = `$a = Get-StartApps | Where-Object Name -like '${q}*' | Select-Object -First 1; if (-not $a) { exit 3 }; Start-Process ('shell:AppsFolder\\' + $a.AppID)`;
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, stdio: "ignore" });
    return;
  }
  throw new Error(`Open ${name} from your app menu.`);
}

/** Open a terminal window that runs one command and stays open (used for the first `claude` login). */
export function openTerminalWith(command: string) {
  if (IS_MAC) {
    execFileSync("osascript", ["-e", 'tell application "Terminal" to activate', "-e", `tell application "Terminal" to do script "${command}"`]);
  } else if (IS_WIN) {
    execFileSync("cmd.exe", ["/d", "/c", "start", '""', "cmd.exe", "/k", command], { windowsHide: true });
  } else {
    for (const [term, ...pre] of [
      ["x-terminal-emulator", "-e"],
      ["gnome-terminal", "--"],
      ["konsole", "-e"],
      ["xterm", "-e"],
    ]) {
      try {
        const child = spawn(term, [...pre, command], { detached: true, stdio: "ignore" });
        child.on("error", () => {});
        child.unref();
        if (child.pid) return;
      } catch {
        /* try the next terminal */
      }
    }
    throw new Error(`Open a terminal and run: ${command}`);
  }
}

/** First match of an executable on PATH (Windows tries PATHEXT), or undefined. */
export function which(name: string): string | undefined {
  const exts = IS_WIN ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").map((e) => e.toLowerCase()) : [""];
  for (const dir of (process.env.PATH || process.env.Path || "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of IS_WIN && /\.[a-z]+$/i.test(name) ? [""] : exts) {
      const p = join(dir, name + ext);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

/**
 * How to start Claude Code without a shell, so prompts with quotes and newlines pass through intact.
 * CLAUDE_BIN wins. Then the native installer's binary (~/.local/bin/claude[.exe]). On Windows an npm
 * install is a claude.cmd shim, which cannot take such arguments, so its cli.js is run with this node.
 */
export function claudeCommand(): { bin: string; pre: string[] } {
  if (process.env.CLAUDE_BIN) return { bin: process.env.CLAUDE_BIN, pre: [] };
  const native = join(homedir(), ".local", "bin", IS_WIN ? "claude.exe" : "claude");
  if (existsSync(native)) return { bin: native, pre: [] };
  if (!IS_WIN) return { bin: "claude", pre: [] };
  const exe = which("claude.exe");
  if (exe) return { bin: exe, pre: [] };
  const shim = which("claude.cmd");
  if (shim) {
    const pkg = join(dirname(shim), "node_modules", "@anthropic-ai", "claude-code");
    for (const f of ["cli.js", "cli.mjs"]) if (existsSync(join(pkg, f))) return { bin: process.execPath, pre: [join(pkg, f)] };
    const bin = join(pkg, "bin", "claude.exe");
    if (existsSync(bin)) return { bin, pre: [] };
  }
  return { bin: "claude.exe", pre: [] }; // not installed: spawn fails with ENOENT, which the setup check reports
}

/**
 * Spawn options for a long-running child we may need to stop with its children later.
 * POSIX: its own process group (killed with a negative pid). Windows: no new console window.
 */
export const groupOpts = IS_WIN ? ({ windowsHide: true } as const) : ({ detached: true } as const);

/** Stop a child and everything it started. */
export function killTree(p?: ChildProcess) {
  if (!p?.pid) return;
  if (IS_WIN) {
    execFile("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-p.pid, "SIGTERM");
  } catch {
    try {
      p.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
}
