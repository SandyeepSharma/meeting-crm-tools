import { describe, expect, it } from "vitest";
import { autoLogPath, claudeInstallCmd, terminalName, userOs } from "./platform";

describe("userOs", () => {
  it("reads the OS from the user agent", () => {
    expect(userOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(userOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("mac");
    expect(userOs("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux");
  });
  it("gives per-OS instructions", () => {
    expect(claudeInstallCmd("windows")).toContain("install.ps1");
    expect(claudeInstallCmd("mac")).toContain("install.sh");
    expect(terminalName("windows")).toBe("PowerShell");
    expect(autoLogPath("linux")).toContain(".local/state");
  });
});
