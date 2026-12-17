// Background jobs for automatic sync, on every OS:
//   macOS   launchd agents in ~/Library/LaunchAgents (ai.meeting-crm.auto.*)
//   Linux   systemd user timers in ~/.config/systemd/user (meeting-crm-auto-*), or crontab lines when
//           there is no systemd user session (WSL without systemd, containers)
//   Windows Task Scheduler tasks \MeetingCRM\auto-* that start a hidden launcher in scripts/auto/state
// Jobs: morning (07:00 calendar read), tick (every 5 min), daily (03:30 fallback sync).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { REPO_ROOT } from "../agent-helper/env.ts";
import { IS_LINUX, IS_MAC, IS_WIN, logFile } from "../agent-helper/platform.ts";

export type AutoJob = { cmd: "morning" | "tick" | "daily"; hour?: number; minute?: number; everyMin?: number };
export const JOBS: AutoJob[] = [
  { cmd: "morning", hour: 7, minute: 0 },
  { cmd: "tick", everyMin: 5 },
  { cmd: "daily", hour: 3, minute: 30 },
];
export const AUTO_LOG = () => logFile("meeting-crm-auto.log");

type Opts = { dryRun?: boolean; thisInstallOnly?: boolean; log?: (m: string) => void };
const quiet = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
};
const read = (f: string) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};

// Jobs start with a bare PATH: pass the installer's own (node, claude, docker, npx) plus the usual homes.
const NODE = existsSync(join(homedir(), ".local/node/bin/node")) ? join(homedir(), ".local/node/bin/node") : process.execPath;
const POSIX_PATH = () =>
  [
    ...new Set(
      [
        dirname(NODE),
        join(homedir(), ".local/bin"),
        ...(IS_MAC ? ["/opt/homebrew/bin"] : []),
        ...(process.env.PATH ?? "").split(delimiter),
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
      ].filter(Boolean),
    ),
  ].join(":");
const NODE_ARGS = ["--experimental-strip-types", "--no-warnings", "scripts/auto/auto.ts"];

// ---------------------------------------------------------------- macOS: launchd
const LA_DIR = join(homedir(), "Library/LaunchAgents");
const label = (j: AutoJob) => `ai.meeting-crm.auto.${j.cmd}`;
const plistFile = (j: AutoJob) => join(LA_DIR, `${label(j)}.plist`);
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plist = (j: AutoJob) => {
  const when = j.everyMin
    ? `<key>StartInterval</key><integer>${j.everyMin * 60}</integer>`
    : `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${j.hour}</integer><key>Minute</key><integer>${j.minute}</integer></dict>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label(j)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(NODE)}</string>
${NODE_ARGS.map((a) => `    <string>${a}</string>`).join("\n")}
    <string>${j.cmd}</string>
  </array>
  <key>WorkingDirectory</key><string>${xml(REPO_ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${xml(POSIX_PATH())}</string>
    <key>HOME</key><string>${xml(homedir())}</string>
  </dict>
  ${when}
  <key>RunAtLoad</key><false/>
  <key>StandardOutPath</key><string>${xml(AUTO_LOG())}</string>
  <key>StandardErrorPath</key><string>${xml(AUTO_LOG())}</string>
</dict>
</plist>
`;
};
const uid = () => String(process.getuid?.() ?? 501);

const mac = {
  install(o: Opts) {
    mkdirSync(LA_DIR, { recursive: true });
    for (const j of JOBS) {
      if (o.dryRun) {
        const tmp = join(REPO_ROOT, "scripts/auto/state", `${label(j)}.plist`);
        mkdirSync(dirname(tmp), { recursive: true });
        writeFileSync(tmp, plist(j));
        execFileSync("plutil", ["-lint", tmp], { stdio: "inherit" });
        o.log?.(`dry run: would install ${plistFile(j)} (${j.cmd})`);
        continue;
      }
      writeFileSync(plistFile(j), plist(j));
      quiet("launchctl", ["bootout", `gui/${uid()}/${label(j)}`]);
      execFileSync("launchctl", ["bootstrap", `gui/${uid()}`, plistFile(j)], { stdio: "inherit" });
      o.log?.(`installed ${label(j)}`);
    }
  },
  list(o: Opts) {
    return JOBS.filter((j) => existsSync(plistFile(j)) && (!o.thisInstallOnly || read(plistFile(j)).includes(`<string>${xml(REPO_ROOT)}</string>`))).map(label);
  },
  uninstall(o: Opts) {
    for (const j of JOBS) {
      if (!this.list(o).includes(label(j))) continue;
      if (o.dryRun) {
        o.log?.(`dry run: would remove ${plistFile(j)}`);
        continue;
      }
      quiet("launchctl", ["bootout", `gui/${uid()}/${label(j)}`]);
      if (existsSync(plistFile(j))) unlinkSync(plistFile(j));
      o.log?.(`removed ${label(j)}`);
    }
  },
  status() {
    return JOBS.some((j) => quiet("launchctl", ["print", `gui/${uid()}/${label(j)}`]));
  },
};

// ---------------------------------------------------------------- Linux: systemd user timers, else cron
const SD_DIR = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user");
const unit = (j: AutoJob) => `meeting-crm-auto-${j.cmd}`;
const sdQuote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const hasSystemd = () => quiet("systemctl", ["--user", "show-environment"]);
const service = (j: AutoJob) => `[Unit]
Description=Meeting CRM automatic sync (${j.cmd})

[Service]
Type=oneshot
WorkingDirectory=${REPO_ROOT}
Environment=${sdQuote(`PATH=${POSIX_PATH()}`)}
Environment=${sdQuote(`HOME=${homedir()}`)}
ExecStart=${[NODE, ...NODE_ARGS, j.cmd].map(sdQuote).join(" ")}
StandardOutput=append:${AUTO_LOG()}
StandardError=append:${AUTO_LOG()}
`;
const timer = (j: AutoJob) => `[Unit]
Description=Meeting CRM automatic sync (${j.cmd}) timer

[Timer]
OnCalendar=${j.everyMin ? `*:0/${j.everyMin}` : `*-*-* ${String(j.hour).padStart(2, "0")}:${String(j.minute).padStart(2, "0")}:00`}
AccuracySec=30s

[Install]
WantedBy=timers.target
`;
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const CRON_TAG = (j: AutoJob) => `# meeting-crm-auto ${j.cmd} ${REPO_ROOT}`;
const cronLine = (j: AutoJob) => {
  const when = j.everyMin ? `*/${j.everyMin} * * * *` : `${j.minute} ${j.hour} * * *`;
  const run = [NODE, ...NODE_ARGS, j.cmd].map(shq).join(" ");
  // % ends the command in crontab, so escape it
  return `${when} cd ${shq(REPO_ROOT)} && PATH=${shq(POSIX_PATH())} ${run} >> ${shq(AUTO_LOG())} 2>&1 ${CRON_TAG(j)}`.replace(/%/g, "\\%");
};
const crontab = () => {
  try {
    return execFileSync("crontab", ["-l"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
const setCrontab = (text: string) => execFileSync("crontab", ["-"], { input: text.endsWith("\n") || !text ? text : text + "\n" });
const isOurCron = (line: string, o: Opts) => / # meeting-crm-auto (morning|tick|daily) /.test(line) && (!o.thisInstallOnly || line.endsWith(` ${REPO_ROOT}`));

const linux = {
  install(o: Opts) {
    if (hasSystemd()) {
      mkdirSync(SD_DIR, { recursive: true });
      for (const j of JOBS) {
        if (o.dryRun) {
          o.log?.(`dry run: would write ${join(SD_DIR, unit(j))}.service and .timer:\n${service(j)}\n${timer(j)}`);
          continue;
        }
        writeFileSync(join(SD_DIR, `${unit(j)}.service`), service(j));
        writeFileSync(join(SD_DIR, `${unit(j)}.timer`), timer(j));
      }
      if (o.dryRun) return;
      execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
      for (const j of JOBS) {
        execFileSync("systemctl", ["--user", "enable", "--now", `${unit(j)}.timer`], { stdio: "inherit" });
        o.log?.(`installed ${unit(j)}.timer`);
      }
      o.log?.("Note: user timers run while you are logged in. To run them after a reboot without logging in: loginctl enable-linger $USER");
      return;
    }
    if (!quiet("sh", ["-c", "command -v crontab"]))
      throw new Error("Neither a systemd user session nor crontab is available. Install cron (e.g. sudo apt install cron) and run this again.");
    const kept = crontab()
      .split("\n")
      .filter((l) => l && !isOurCron(l, { thisInstallOnly: false }));
    const next = [...kept, ...JOBS.map(cronLine)].join("\n");
    if (o.dryRun) return o.log?.(`dry run: would set these crontab lines:\n${JOBS.map(cronLine).join("\n")}`);
    setCrontab(next);
    o.log?.("installed crontab entries (morning, tick, daily)");
  },
  list(o: Opts) {
    const units = JOBS.filter(
      (j) =>
        existsSync(join(SD_DIR, `${unit(j)}.service`)) &&
        (!o.thisInstallOnly || read(join(SD_DIR, `${unit(j)}.service`)).includes(`WorkingDirectory=${REPO_ROOT}\n`)),
    ).map((j) => `${unit(j)}.timer`);
    const cron = crontab()
      .split("\n")
      .filter((l) => isOurCron(l, o))
      .map((l) => `crontab: ${l.split(" # ")[1]}`);
    return [...units, ...cron];
  },
  uninstall(o: Opts) {
    const found = this.list(o);
    for (const j of JOBS) {
      if (!found.includes(`${unit(j)}.timer`)) continue;
      if (o.dryRun) {
        o.log?.(`dry run: would remove ${unit(j)}.timer and .service`);
        continue;
      }
      quiet("systemctl", ["--user", "disable", "--now", `${unit(j)}.timer`]);
      for (const ext of ["timer", "service"]) {
        const f = join(SD_DIR, `${unit(j)}.${ext}`);
        if (existsSync(f)) unlinkSync(f);
      }
      o.log?.(`removed ${unit(j)}.timer`);
    }
    if (!o.dryRun && found.some((f) => f.endsWith(".timer"))) quiet("systemctl", ["--user", "daemon-reload"]);
    if (found.some((f) => f.startsWith("crontab:"))) {
      if (o.dryRun) return o.log?.("dry run: would remove the meeting-crm-auto crontab lines");
      setCrontab(
        crontab()
          .split("\n")
          .filter((l) => l && !isOurCron(l, o))
          .join("\n"),
      );
      o.log?.("removed crontab entries");
    }
  },
  status() {
    if (JOBS.some((j) => quiet("systemctl", ["--user", "is-active", "--quiet", `${unit(j)}.timer`]))) return true;
    return crontab()
      .split("\n")
      .some((l) => isOurCron(l, { thisInstallOnly: false }));
  },
};

// ---------------------------------------------------------------- Windows: Task Scheduler
const TASK_FOLDER = "MeetingCRM";
const task = (j: AutoJob) => `\\${TASK_FOLDER}\\auto-${j.cmd}`;
const LAUNCH_DIR = join(REPO_ROOT, "scripts", "auto", "state", "launchers");
const launcherCmd = (j: AutoJob) => join(LAUNCH_DIR, `run-${j.cmd}.cmd`);
const launcherVbs = (j: AutoJob) => join(LAUNCH_DIR, `run-${j.cmd}.vbs`);
const taskXml = (j: AutoJob) => {
  try {
    return execFileSync("schtasks", ["/Query", "/TN", task(j), "/XML"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  } catch {
    return "";
  }
};

const win = {
  install(o: Opts) {
    if (!o.dryRun) mkdirSync(LAUNCH_DIR, { recursive: true });
    for (const j of JOBS) {
      // cmd: runs the job and appends to the log. vbs: starts the cmd with no window, so nothing flashes every 5 minutes.
      const cmd = [
        "@echo off",
        "chcp 65001 >nul",
        `cd /d "${REPO_ROOT}"`,
        `"${NODE}" ${NODE_ARGS.join(" ").replace(/\//g, "\\")} ${j.cmd} >> "${AUTO_LOG()}" 2>&1`,
        "",
      ].join("\r\n");
      const vbs = `CreateObject("WScript.Shell").Run """${launcherCmd(j)}""", 0, False\r\n`;
      const schedule = j.everyMin
        ? ["/SC", "MINUTE", "/MO", String(j.everyMin)]
        : ["/SC", "DAILY", "/ST", `${String(j.hour).padStart(2, "0")}:${String(j.minute).padStart(2, "0")}`];
      const args = ["/Create", "/F", "/TN", task(j), "/TR", `wscript.exe //B //Nologo "${launcherVbs(j)}"`, ...schedule];
      if (o.dryRun) {
        o.log?.(`dry run: would write ${launcherCmd(j)} and ${launcherVbs(j)}, then run: schtasks ${args.join(" ")}`);
        continue;
      }
      writeFileSync(launcherCmd(j), cmd, "utf8");
      // wscript reads UTF-16 with a BOM, which keeps non-ASCII folder names intact
      writeFileSync(launcherVbs(j), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbs, "utf16le")]));
      execFileSync("schtasks", args, { stdio: "inherit", windowsHide: true });
      o.log?.(`installed task ${task(j)}`);
    }
  },
  list(o: Opts) {
    return JOBS.filter((j) => {
      const x = taskXml(j);
      return x && (!o.thisInstallOnly || x.toLowerCase().includes(LAUNCH_DIR.toLowerCase()));
    }).map(task);
  },
  uninstall(o: Opts) {
    for (const t of this.list(o)) {
      if (o.dryRun) {
        o.log?.(`dry run: would delete task ${t}`);
        continue;
      }
      quiet("schtasks", ["/Delete", "/F", "/TN", t]);
      o.log?.(`removed task ${t}`);
    }
  },
  status() {
    return JOBS.some((j) => quiet("schtasks", ["/Query", "/TN", task(j)]));
  },
};

const impl = IS_MAC ? mac : IS_WIN ? win : IS_LINUX ? linux : null;
const unsupported = () => {
  throw new Error(`Automatic sync is not supported on ${process.platform}.`);
};

/** What runs the jobs on this OS, for messages. */
export const SCHEDULER = IS_MAC ? "launchd" : IS_WIN ? "Task Scheduler" : IS_LINUX ? "systemd timers or cron" : process.platform;
export const installAuto = (o: Opts = {}) => (impl ? impl.install(o) : unsupported());
export const uninstallAuto = (o: Opts = {}) => (impl ? impl.uninstall(o) : unsupported());
export const listAuto = (o: Opts = {}): string[] => (impl ? impl.list(o) : []);
export const autoStatus = (): boolean => (impl ? impl.status() : false);
