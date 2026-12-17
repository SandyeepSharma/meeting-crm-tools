# Meeting CRM

A free CRM that fills itself in from your meetings. It runs on your own computer (macOS, Windows or Linux), uses your own Claude subscription, and reads your calls from Wispr Flow. No hosted servers, no accounts with us, no API keys.

After each call it pulls the transcript, works out who was there, what was promised (by you and by them), what to follow up on, and keeps people, companies, deals and a to-do list up to date. You get a daily brief, call recaps you can send, a scorecard for how the call went, and an Ask box that answers questions across all your meetings.

Works with [Wispr Flow](https://wisprflow.ai). Not affiliated with or endorsed by Wispr.

<!-- SCREENSHOTS: generated from the demo dataset by `node scripts/shoot-demo.mjs`, see docs/PUBLIC_RELEASE_CHECKLIST.md -->

## What you need

- A Mac (Apple silicon or Intel), a Windows 10/11 PC, or Linux. Windows can run it natively (PowerShell) or inside WSL2, see [Windows](#windows).
- [Claude Code](https://claude.com/claude-code) logged in with your Claude subscription.
- **Wispr Flow first:** [sign up here, free to start](https://ref.wisprflow.ai/divykairoth/oct) (my referral link). Turn on its meeting recording and switch on the Wispr Flow connector in claude.ai (Settings, Connectors).
- A calendar connected inside Wispr Flow (Google or Outlook).
- Node 22 or newer, git, and Docker (Docker Desktop on Mac and Windows, Colima on Mac, Docker Engine or Desktop on Linux). The installer checks all of these and tells you what is missing.

## Install

One command, macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/kairothq/meeting-crm/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/kairothq/meeting-crm/main/scripts/install.ps1 | iex
```

Or from Claude Code, as a plugin:

```
/plugin marketplace add kairothq/meeting-crm
/plugin install meeting-crm@meeting-crm
/meeting-crm:install
```

Or by hand:

```sh
git clone https://github.com/kairothq/meeting-crm meeting-crm && cd meeting-crm
bash scripts/install.sh                                         # macOS, Linux
powershell -ExecutionPolicy Bypass -File scripts\install.ps1    # Windows
```

The installer asks for your name, email and the name Wispr Flow uses for you, starts a local database, loads a demo dataset so you can look around, creates your login and opens the app at the setup wizard.

## First run

The wizard has six steps, each with a button and a green check:

1. Claude: detects Claude Code and your login.
2. Wispr Flow: checks the connector can read your meetings, and opens the connector settings if not.
3. Calendar: checks Wispr Flow sees your calendar.
4. You: your name, what Wispr calls you, and an email for review copies.
5. First sync: removes the demo data, pulls the last 30 days and analyses them in the background.
6. Automatic sync: checks for new meetings every few minutes, even with the tab closed (launchd on macOS, a systemd user timer or cron on Linux, Task Scheduler on Windows).

You can come back any time at `http://localhost:5173/#/setup`.

## Use it from Claude Code (MCP)

The installer registers a `meeting-crm` MCP server in Claude Code, so any Claude Code session can read your calls, promises, people and deals, and ask your meetings questions. Try: "use meeting-crm, what promises are late?". Details and Claude Desktop setup: `docs/MCP.md`.

## Everyday use

```sh
bash scripts/run.sh start    # app and helper (Supabase keeps running)
bash scripts/run.sh stop
npm run wispr:sync           # pull and analyse new meetings now
```

On Windows use `powershell -ExecutionPolicy Bypass -File scripts\run.ps1 start` (or `stop`, `status`). The `npm run` commands are the same everywhere.

Or use the plugin skills: `/meeting-crm:start`, `:stop`, `:sync`, `:process`, `:uninstall`.

## How sync works

Your own Claude Code runs headless (`claude -p`) with only the Wispr Flow read tools allowed. It lists new meetings, reads every transcript and the participants, and the script saves them to a database on your computer. A second Claude pass extracts people, promises, decisions and the scorecard. Claude calls go through your subscription, the same as if you typed them yourself.

## Privacy

- Everything lives in a Docker Postgres on your computer. Nothing is uploaded to us. There is no telemetry.
- Meeting text is sent to Claude (Anthropic) because that is how it is analysed, exactly like using Claude yourself. Wispr Flow's own terms apply to your recordings.
- Sessions tagged as private (therapy, family, personal) stay out of every business view and Ask.
- Notes emails are off by default. Review mode only ever mails you; sending to clients is a separate switch.
- The demo dataset is fictional.

## Stopping and removing

**Log out.** Settings, Account and data, Log out. Your data stays on this computer.

**Stop for now.** Nothing is deleted:

```sh
bash scripts/run.sh stop     # app and helper
npx supabase stop            # also the database (data is kept)
npm run auto:uninstall       # turns off the background sync (any OS)
```

Windows: `scripts\run.ps1 stop` instead of `run.sh stop`.

**Remove completely.** Any one of these:

```sh
bash scripts/uninstall.sh              # asks you to type DELETE
bash scripts/uninstall.sh --dry-run    # only shows what would be deleted
bash scripts/uninstall.sh --keep-code  # delete the data but keep the folder
```

Windows: `powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1` with `-DryRun`, `-KeepCode` or `-Yes`.

or Settings, Account and data, "Remove from this computer", or `/meeting-crm:uninstall` in Claude Code.

What is deleted: the local database (every meeting, person, promise, note and transcript), the app and helper, the background sync jobs, the Claude Code connection `meeting-crm`, caches and logs, and the install folder.

What is not: your Claude account and the Wispr Flow connector live in their own accounts. To disconnect Wispr Flow, open claude.ai, Settings, Connectors. To sign Claude Code out, run `claude` and use `/logout`. Your recordings in Wispr Flow are never touched.

## Windows

Two ways, pick one:

**Native (PowerShell).** Simplest if you use Windows apps day to day.

1. Install the requirements: `winget install Git.Git OpenJS.NodeJS.LTS Docker.DockerDesktop`, open Docker Desktop once, and install Claude Code with `irm https://claude.ai/install.ps1 | iex`.
2. Run the installer: `irm https://raw.githubusercontent.com/kairothq/meeting-crm/main/scripts/install.ps1 | iex`. To pass answers up front: `& ([scriptblock]::Create((irm <same url>))) -Name "First Last" -Email you@example.com -WisprName First -Auto`.
3. Background sync uses Task Scheduler (tasks under `\MeetingCRM`), runs hidden every 5 minutes while you are logged in, and logs to `%LOCALAPPDATA%\meeting-crm\logs\meeting-crm-auto.log`.
4. Private sessions unlock with Windows Hello instead of Touch ID.

If PowerShell blocks the scripts, run them with `powershell -ExecutionPolicy Bypass -File ...` as shown above, or once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

**WSL2 (Linux inside Windows).** Best if you already work in WSL.

1. `wsl --install -d Ubuntu`, then in Docker Desktop turn on Settings, Resources, WSL integration for Ubuntu.
2. Inside Ubuntu: install Node 22 (`nvm install 22`) and Claude Code (`curl -fsSL https://claude.ai/install.sh | bash`), log in with `claude`.
3. Clone into the Linux file system (`~/meeting-crm`, not `/mnt/c/...`, which is much slower) and run `bash scripts/install.sh`. Open http://localhost:5173 in your Windows browser.
4. Background sync uses a systemd user timer. Turn systemd on in `/etc/wsl.conf` (`[boot]` then `systemd=true`, then `wsl --shutdown`), or the installer falls back to cron (`sudo service cron start`). Jobs only run while WSL is running.

## Linux

Use `bash scripts/install.sh` as on macOS. Background sync uses systemd user timers (`systemctl --user list-timers 'meeting-crm-*'`), or cron when there is no systemd user session. Timers run while you are logged in; run `loginctl enable-linger $USER` to keep them going after a reboot. Logs: `~/.local/state/meeting-crm/meeting-crm-auto.log`. Notes PDFs need a Chromium: `npx playwright install chromium-headless-shell`, or an installed Chrome.

## Need it for your team?

I can set it up for you or your team. [Get in touch](https://meeting-crm-site.pages.dev/#team).

## Development

React, shadcn-admin-kit, Supabase (Postgres, Edge Functions). `npm run dev` for the app, `npm run agent:helper` for the local helper, `npm run typecheck`, `npm run test:unit:app`.

## Licence and credits

Meeting CRM is built by Divy Kairoth and MIT licensed, see [LICENSE.md](LICENSE.md). It is built on:

- [Atomic CRM](https://github.com/marmelab/atomic-crm) by Marmelab, MIT licence, Copyright (c) Marmelab.
- [shadcn/ui](https://ui.shadcn.com) components, MIT licence, Copyright (c) shadcn.
- [shadcn-admin-kit](https://github.com/marmelab/shadcn-admin-kit) and react-admin by Marmelab, MIT licence.

The original licence notices are kept in LICENSE.md and must stay in every copy.
