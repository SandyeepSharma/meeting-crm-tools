// Which OS the browser runs on, for instructions that differ (install command, terminal, log folder).
// The app and the agent helper run on the same computer, so the browser's OS is the helper's OS.
export type UserOs = "mac" | "windows" | "linux";

export function userOs(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent): UserOs {
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac|iPhone|iPad/i.test(ua)) return "mac";
  return "linux";
}

/** One-line Claude Code installer for this OS (official commands from claude.com/claude-code). */
export const claudeInstallCmd = (os: UserOs = userOs()) =>
  os === "windows" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";

/** Where to paste a command. */
export const terminalName = (os: UserOs = userOs()) => (os === "windows" ? "PowerShell" : "Terminal");

/** Where the automatic sync log lives (see scripts/agent-helper/platform.ts logDir). */
export const autoLogPath = (os: UserOs = userOs()) =>
  os === "mac"
    ? "~/Library/Logs/meeting-crm-auto.log"
    : os === "windows"
      ? "%LOCALAPPDATA%\\meeting-crm\\logs\\meeting-crm-auto.log"
      : "~/.local/state/meeting-crm/meeting-crm-auto.log";
