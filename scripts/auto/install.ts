// Install or remove the background jobs for automatic sync (T17), on macOS, Linux and Windows.
//   node --experimental-strip-types scripts/auto/install.ts [--uninstall] [--dry-run] [--list] [--this-install]
//   --this-install  with --uninstall or --list: only jobs that point at this folder (used by the uninstallers)
// Jobs: morning (07:00 calendar read), tick (every 5 min), daily (03:30 fallback sync). See schedule.ts for
// where each OS keeps them. Log: meeting-crm-auto.log in the log folder (printed after install).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../agent-helper/env.ts";
import { AUTO_LOG, installAuto, listAuto, SCHEDULER, uninstallAuto } from "./schedule.ts";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const opts = { dryRun: DRY, thisInstallOnly: args.includes("--this-install"), log: (m: string) => process.stdout.write(`${m}\n`) };

try {
  run();
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
}

function run() {
  if (args.includes("--list")) {
    for (const j of listAuto(opts)) process.stdout.write(`${j}\n`);
  } else if (args.includes("--uninstall")) {
    uninstallAuto(opts);
  } else {
    if (!DRY) {
      // notes emails only for calls from now on, never a backfill of old meetings
      const f = join(REPO_ROOT, "scripts/auto/state/state.json");
      mkdirSync(join(REPO_ROOT, "scripts/auto/state"), { recursive: true });
      let st: { notes_since?: string } = {};
      try {
        st = JSON.parse(readFileSync(f, "utf8"));
      } catch {
        /* new */
      }
      writeFileSync(f, JSON.stringify({ ...st, notes_since: st.notes_since ?? new Date().toISOString() }, null, 2));
    }
    installAuto(opts);
    if (!DRY) process.stdout.write(`Automatic sync is on (${SCHEDULER}). Logs: ${AUTO_LOG()}\n`);
  }
}
