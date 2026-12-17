import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startUninstall, uninstallCommand } from "./uninstall.ts";

const dirs: string[] = [];
const fakeRoot = (guard: boolean) => {
  const d = mkdtempSync(join(tmpdir(), "uninstall-guard-"));
  dirs.push(d);
  if (guard) writeFileSync(join(d, ".no-uninstall"), "keep");
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("uninstall step", () => {
  it("refuses and never spawns when .no-uninstall exists, even with DELETE", () => {
    const spawner = vi.fn();
    const r = startUninstall(fakeRoot(true), "DELETE", spawner);
    expect(r.ok).toBe(false);
    expect(r.blocked).toBe(true);
    expect(r.detail).toBe("Removal is turned off for this install.");
    expect(spawner).not.toHaveBeenCalled();
  });
  it("refuses without the typed word DELETE", () => {
    const spawner = vi.fn();
    expect(startUninstall(fakeRoot(false), "delete", spawner).ok).toBe(false);
    expect(startUninstall(fakeRoot(false), undefined, spawner).ok).toBe(false);
    expect(spawner).not.toHaveBeenCalled();
  });
  it("starts uninstall.sh --yes when allowed", () => {
    const spawner = vi.fn();
    const root = fakeRoot(false);
    const r = startUninstall(root, "DELETE", spawner);
    expect(r.ok).toBe(true);
    const [cmd, cmdArgs] = uninstallCommand(root);
    expect(spawner).toHaveBeenCalledWith(cmd, cmdArgs, expect.objectContaining({ cwd: root }));
  });
  it("uses bash on macOS and Linux, PowerShell on Windows", () => {
    expect(uninstallCommand("/r", false)).toEqual(["bash", [join("/r", "scripts/uninstall.sh"), "--yes"]]);
    const [cmd, cmdArgs] = uninstallCommand("C:/r", true);
    expect(cmd).toBe("powershell.exe");
    expect(cmdArgs.slice(-2)).toEqual([join("C:/r", "scripts", "uninstall.ps1"), "-Yes"]);
  });
});
