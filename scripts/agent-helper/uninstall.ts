// The "uninstall" step of the helper's /setup endpoint: starts the uninstaller with --yes, detached
// (scripts/uninstall.sh on macOS and Linux, scripts/uninstall.ps1 -Yes on Windows).
// The script stops this helper itself, so the child must outlive it. Refuses when the install folder
// has a .no-uninstall file, and unless the caller sent the typed word DELETE.
import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { IS_WIN, logFile } from "./platform.ts";

export type UninstallResult = { ok: boolean; detail: string; blocked?: boolean };
type Spawner = (cmd: string, args: string[], opts: { cwd: string; logFile: string }) => void;

const defaultSpawner: Spawner = (cmd, args, { cwd, logFile }) => {
  const fd = openSync(logFile, "a");
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", fd, fd], windowsHide: true });
  child.unref();
};

/** The uninstaller command for this OS. */
export function uninstallCommand(root: string, win = IS_WIN): [string, string[]] {
  return win
    ? ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts", "uninstall.ps1"), "-Yes"]]
    : ["bash", [join(root, "scripts/uninstall.sh"), "--yes"]];
}

export function startUninstall(root: string, confirm: unknown, spawner: Spawner = defaultSpawner): UninstallResult {
  if (existsSync(join(root, ".no-uninstall"))) {
    return { ok: false, blocked: true, detail: "Removal is turned off for this install." };
  }
  if (confirm !== "DELETE") return { ok: false, detail: "Type DELETE to confirm." };
  const [cmd, args] = uninstallCommand(root);
  spawner(cmd, args, { cwd: root, logFile: logFile("meeting-crm-uninstall.log") });
  return { ok: true, detail: "Removing... you can close this tab." };
}
