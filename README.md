# Meeting CRM

A CRM that fills itself in from your meetings. It runs entirely on your own computer (Windows, macOS or Linux), uses your own Claude subscription, and reads your calls from Wispr Flow. There are no hosted servers and no API keys to manage.

After each call it pulls the transcript, works out who was there, what was promised (by you and by them) and what needs a follow-up, and keeps people, companies, deals and a to-do list up to date. On top of that you get a daily brief, call recaps you can send, a scorecard for each call, and an **Ask** box that answers questions across all your meetings.

Works with [Wispr Flow](https://wisprflow.ai). Not affiliated with or endorsed by Wispr.

**Contents:** [How it works](#how-it-works) · [Requirements](#requirements) · [Install](#install) · [Your login and password](#your-login-and-password) · [First run](#first-run) · [Everyday use](#everyday-use) · [Background sync](#background-sync) · [Use it from Claude Code (MCP)](#use-it-from-claude-code-mcp) · [Troubleshooting](#troubleshooting) · [Privacy](#privacy) · [Stopping and removing](#stopping-and-removing) · [Development](#development)

---

## How it works

Five pieces run on your computer. Only two things leave it: calls to Claude (through your own Claude Code login) and reads from Wispr Flow (through the Wispr Flow connector in your Claude account).

```mermaid
flowchart LR
    subgraph PC["Your computer"]
        UI["React app<br/>localhost:5173"]
        subgraph Docker["Supabase in Docker"]
            DB[("Postgres<br/>:54322")]
            API["API + Auth<br/>:54321"]
            FN["Edge functions<br/>ingest-meeting, wispr-ai, embed, ..."]
        end
        HELPER["Agent helper<br/>localhost:8766"]
        SYNC["Wispr sync<br/>scripts/wispr-sync"]
        SCHED["Scheduler<br/>Task Scheduler / launchd / systemd / cron"]
        MCP["MCP server<br/>scripts/mcp"]
    end
    CLAUDE["claude -p<br/>(your Claude Code login)"]
    WISPR["Wispr Flow<br/>(via claude.ai connector)"]

    UI -->|reads and writes data| API
    API --> DB
    UI -->|Ask, AI actions| FN
    FN -->|needs a model| HELPER
    HELPER --> CLAUDE
    SCHED -->|every 5 min| SYNC
    HELPER -->|Sync button| SYNC
    SYNC --> CLAUDE
    CLAUDE --> WISPR
    SYNC -->|saves meetings| FN
    MCP --> API
    MCP -->|ask| HELPER
```

### The pieces

| Piece                    | What it does                                                                                                                                                                                                                                                                                                                                                       | Where the code is                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| **Web app**              | The CRM screens: home brief, meetings, people, companies, deals, promises, Ask, settings and the setup wizard. Built with React, shadcn-admin-kit and react-admin (it started life as [Atomic CRM](https://github.com/marmelab/atomic-crm)). Runs with Vite on `http://localhost:5173`.                                                                            | `src/`, mainly `src/components/atomic-crm/wispr/`                                          |
| **Local Supabase**       | The database and backend, running in Docker: Postgres for all data, Supabase Auth for your login, and edge functions for server-side work (saving meetings, Ask, embeddings, the MCP endpoint). Started with `npx supabase start`.                                                                                                                                 | `supabase/` (schema in `schemas/`, migrations in `migrations/`, functions in `functions/`) |
| **Agent helper**         | A small Node server on `localhost:8766`. It is the bridge between the database and Claude: when the app or an edge function needs a model, the helper runs your Claude Code headless (`claude -p`). It also queues meeting analysis, starts syncs, runs the setup wizard steps and makes notes PDFs. Requests need a shared token (the local Supabase secret key). | `scripts/agent-helper/` (`server.ts` lists every endpoint)                                 |
| **Wispr sync**           | Pulls new meetings from Wispr Flow. It runs `claude -p` with only the Wispr Flow read tools allowed; a hook saves each raw tool response to a cache so transcripts are never retyped by the model. The script rebuilds each meeting from the cache and sends it to the `ingest-meeting` edge function.                                                             | `scripts/wispr-sync/`                                                                      |
| **Background scheduler** | Runs sync on its own, even when the browser tab is closed. Uses Task Scheduler on Windows, launchd on macOS, and a systemd user timer (or cron) on Linux.                                                                                                                                                                                                          | `scripts/auto/` (`schedule.ts` installs the jobs, `auto.ts` runs them)                     |
| **MCP server**           | Lets Claude Code, Claude Desktop or any MCP app read and update your CRM (meetings, promises, people, deals, Ask).                                                                                                                                                                                                                                                 | `scripts/mcp/server.ts`, details in [docs/MCP.md](docs/MCP.md)                             |

### The life of a meeting

1. **You have a call.** Wispr Flow records it and links it to your calendar.
2. **Sync picks it up.** Every 5 minutes the scheduler runs a `tick`. If a calendar call ended at least 10 minutes ago, it starts a sync. You can also press Sync in the app or run `npm run wispr:sync`.
3. **Claude fetches it.** `claude -p` (the fast Haiku model by default) lists new meetings and reads each transcript and participant list through the Wispr Flow connector. Nothing else is allowed in that run.
4. **It is saved.** The sync script assembles the meeting from the cached responses and posts it to the `ingest-meeting` edge function, which stores it in Postgres and records a `sync_runs` row.
5. **It is analysed.** The agent helper runs the meeting pipeline (`supabase/functions/_shared/pipeline/`) with Claude as the model: speakers, people and companies, promises, decisions, follow-ups, a recap and a scorecard. Text is also turned into embeddings (gte-small) so Ask can search it.
6. **You see it.** The app shows the meeting, updates people, deals and the promise list, and puts it in tomorrow's brief.

Three scheduled jobs drive this: `morning` (07:00, reads today's calendar), `tick` (every 5 minutes, syncs after calls and sends any pending notes emails), and `daily` (03:30, a full catch-up sync in case something was missed).

### Where things live on disk

| Path                         | What it is                                                                                            | In git?            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------ |
| `.run/login.txt`             | Your login email and the password the installer generated                                             | No                 |
| `.run/owner.json`            | Your review email and sender settings (written by the installer and the wizard)                       | No                 |
| `.run/*.log`, `.run/*.pid`   | Logs and process ids for the app (`vite`) and the agent helper (`helper`)                             | No                 |
| `.env.development.local`     | The app's Supabase URL and public key, written by the installer                                       | No                 |
| `supabase/signing_keys.json` | The key the local Supabase uses to sign login tokens. **Generated by the installer on first install** | No, it is a secret |
| `scripts/wispr-sync/cache/`  | Raw Wispr responses from past syncs                                                                   | No                 |
| Docker volumes               | The Postgres database with all your meetings and contacts                                             | n/a                |

---

## Requirements

- **A computer:** Windows 10 or 11, macOS (Apple silicon or Intel), or Linux. Windows can run it natively in PowerShell or inside WSL2.
- **[Claude Code](https://claude.com/claude-code)** installed and logged in with your Claude subscription. Without it the app still opens, but sync and every AI feature are off.
- **Wispr Flow** with meeting recording turned on, a calendar (Google or Outlook) connected inside Wispr Flow, and the **Wispr Flow connector switched on in claude.ai** (Settings, Connectors).
- **Node 22 or newer**, **git**, and **Docker** (Docker Desktop on Windows and macOS, or Colima on macOS; Docker Engine or Desktop on Linux). Docker must be running before you install.

The installer checks all of these and tells you what is missing.

---

## Install

This copy lives in a private repository, so clone it first and run the installer from inside the folder. The installer notices it is in a checkout and uses it instead of downloading anything.

### Windows (PowerShell)

1. Install the tools, then open Docker Desktop once and wait until it says it is running:

   ```powershell
   winget install Git.Git OpenJS.NodeJS.LTS Docker.DockerDesktop
   irm https://claude.ai/install.ps1 | iex     # Claude Code, then run `claude` once to log in
   ```

2. Clone and install:

   ```powershell
   git clone https://github.com/SandyeepSharma/meeting-crm-tools meeting-crm
   cd meeting-crm
   powershell -ExecutionPolicy Bypass -File scripts\install.ps1
   ```

   You can answer the questions up front: `... install.ps1 -Name "First Last" -Email you@example.com -WisprName First -Auto`. Add `-DryRun` to only check the requirements.

If PowerShell refuses to run scripts, keep using `powershell -ExecutionPolicy Bypass -File ...` as above, or allow local scripts once with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

**WSL2 instead?** If you already work in WSL: run `wsl --install -d Ubuntu`, turn on WSL integration for Ubuntu in Docker Desktop (Settings, Resources), install Node 22 and Claude Code inside Ubuntu, clone into the Linux file system (`~/meeting-crm`, not `/mnt/c/...`, which is much slower) and follow the Linux steps. Open `http://localhost:5173` in your Windows browser. For background sync, turn on systemd in `/etc/wsl.conf` (`[boot]` then `systemd=true`, then `wsl --shutdown`), or the installer falls back to cron (`sudo service cron start`). Jobs only run while WSL is running.

### macOS

```sh
# Node 22+, git and Docker Desktop (or Colima) first, e.g. with Homebrew:
brew install node git && brew install --cask docker
curl -fsSL https://claude.ai/install.sh | bash   # Claude Code, then run `claude` once to log in

git clone https://github.com/SandyeepSharma/meeting-crm-tools meeting-crm
cd meeting-crm
bash scripts/install.sh
```

### Linux

```sh
# Node 22+ (e.g. via nvm), git and Docker Engine first; make sure your user can run `docker info`.
curl -fsSL https://claude.ai/install.sh | bash   # Claude Code, then run `claude` once to log in

git clone https://github.com/SandyeepSharma/meeting-crm-tools meeting-crm
cd meeting-crm
bash scripts/install.sh
```

For notes PDFs on Linux you also need a Chromium: `npx playwright install chromium-headless-shell`, or an installed Chrome.

### What the installer does

It runs nine steps and prints each one:

1. Checks git, Node 22+, Docker (installed and running), Claude Code and Wispr Flow.
2. Uses this checkout (or clones one if run from elsewhere).
3. Runs `npm install`.
4. Asks for your name, your email (your login on this computer only) and the name Wispr Flow uses for you in transcripts, and generates a random password.
5. Generates `supabase/signing_keys.json` if it does not exist yet, then starts Supabase in Docker. **The first run downloads Docker images and takes a few minutes.**
6. Applies the database migrations and writes `.env.development.local`.
7. Loads a fictional demo dataset so you can look around, creates your login, and saves it to `.run/login.txt`.
8. Starts the web app and the agent helper.
9. Saves `.run/owner.json`, optionally turns on background sync, registers the `meeting-crm` MCP server in Claude Code, and opens the setup wizard in your browser.

---

## Your login and password

The installer creates one login for you and prints it at the end. It is also saved here:

- Windows: `.run\login.txt` in the install folder (only your Windows user can read it)
- macOS and Linux: `.run/login.txt` (permissions `600`)

```
email: you@example.com
password: Xy3...generated...
```

**Editing `login.txt` does not change your password.** The file is only a note the installer leaves for you. The real password is stored in the local Supabase Auth database. To change it, run:

```sh
npm run password:set                              # new random password, saved to .run/login.txt
npm run password:set -- --password "your-choice"  # a password you pick (8+ characters)
```

Supabase must be running. The script updates the database and rewrites `login.txt` so the two stay in step. The "reset password" button in the app's settings sends an email, which does not work on a local-only install, so use the command instead.

If Claude Code uses the MCP server, its `ask` tool logs in with the password stored when it was registered. After a change, register it again (see [Use it from Claude Code](#use-it-from-claude-code-mcp)).

---

## First run

The app opens at the setup wizard. It has six steps, each with a button and a green check:

1. **Claude:** finds Claude Code and checks you are logged in.
2. **Wispr Flow:** checks the connector can read your meetings, and opens the connector settings if not.
3. **Calendar:** checks Wispr Flow can see your calendar.
4. **You:** your name, what Wispr calls you, and an email for review copies.
5. **First sync:** removes the demo data, pulls the last 30 days of meetings and analyses them in the background.
6. **Automatic sync:** turns on the background scheduler.

You can come back to it any time at `http://localhost:5173/#/setup`.

---

## Everyday use

Supabase keeps running in Docker after a restart of the app. The app and the helper need to be started again after you reboot.

|                                     | Windows                                                          | macOS / Linux                |
| ----------------------------------- | ---------------------------------------------------------------- | ---------------------------- |
| Start app and helper                | `powershell -ExecutionPolicy Bypass -File scripts\run.ps1 start` | `bash scripts/run.sh start`  |
| Stop them                           | `... scripts\run.ps1 stop`                                       | `bash scripts/run.sh stop`   |
| Are they running?                   | `... scripts\run.ps1 status`                                     | `bash scripts/run.sh status` |
| Start the database (after a reboot) | `npx supabase start`                                             | `npx supabase start`         |
| Sync new meetings now               | `npm run wispr:sync`                                             | `npm run wispr:sync`         |

Then open `http://localhost:5173`.

From Claude Code you can also use the plugin skills: `/meeting-crm:start`, `:stop`, `:sync`, `:process`, `:uninstall`.

Useful addresses while it runs:

- App: `http://localhost:5173`
- Supabase Studio (browse the database tables): `http://localhost:54323`
- Agent helper health check: `http://localhost:8766/health`

---

## Background sync

`npm run auto:install` turns it on (the wizard and the installer's `-Auto` / auto option do the same), and `npm run auto:uninstall` turns it off. It works the same way on every OS, with the native scheduler underneath:

| OS      | Scheduler                                                                      | Where to look                                      | Log file                                               |
| ------- | ------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------ |
| Windows | Task Scheduler, tasks under `\MeetingCRM` (run hidden while you are logged in) | Task Scheduler, Task Scheduler Library, MeetingCRM | `%LOCALAPPDATA%\meeting-crm\logs\meeting-crm-auto.log` |
| macOS   | launchd agents                                                                 | `launchctl list \| grep meeting-crm`               | `~/Library/Logs/meeting-crm-auto.log`                  |
| Linux   | systemd user timers, or cron when there is no systemd user session             | `systemctl --user list-timers 'meeting-crm-*'`     | `~/.local/state/meeting-crm/meeting-crm-auto.log`      |

On Linux, timers only run while you are logged in; run `loginctl enable-linger $USER` to keep them going after a reboot.

To see what would be installed without changing anything: `npm run auto:install -- --dry-run`. To list what is installed: `npm run auto:install -- --list`.

---

## Use it from Claude Code (MCP)

The installer registers an MCP server called `meeting-crm` in Claude Code, so any Claude Code session can use your CRM. Try: _"use meeting-crm, what promises are late?"_

It can read (overview, Ask, search, meetings, promises, people, deals) and make small updates (add or update a promise, set a follow-up, add a note). It never returns private meetings, never deletes anything and never sends email.

To register it again by hand, for example after changing your password:

```sh
claude mcp remove -s user meeting-crm
claude mcp add -s user meeting-crm -e CRM_EMAIL=you@example.com -e CRM_PASSWORD=<password from .run/login.txt> -- node --experimental-strip-types --no-warnings "<install folder>/scripts/mcp/server.ts"
```

On Windows, use the full path to `node.exe` (for example `"C:\Program Files\nodejs\node.exe"`) and a Windows path to `server.ts`. Claude Desktop setup and the full tool list are in [docs/MCP.md](docs/MCP.md).

---

## Troubleshooting

| Problem                                              | What to check                                                                                                                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installer says Docker is not running                 | Open Docker Desktop and wait until it says it is running, then run the installer again.                                                                                                       |
| `npx supabase start` fails about `signing_keys.json` | The file is missing. Run the installer again (it creates it), or create it yourself: write `[]` into `supabase/signing_keys.json`, then run `npx supabase gen signing-key --algorithm ES256`. |
| Can't log in                                         | Check `.run/login.txt`. If you edited it, the old password is still the real one. Set a new one with `npm run password:set`.                                                                  |
| App shows "The local agent helper is not running"    | Start it: `scripts\run.ps1 start` or `bash scripts/run.sh start`. Its log is `.run/helper.log`.                                                                                               |
| Sync finds nothing                                   | In claude.ai, Settings, Connectors, make sure Wispr Flow is on. Run `claude` once to check you are logged in. Then try `npm run wispr:sync`.                                                  |
| Port already in use                                  | Set other ports: `VITE_PORT` and `AGENT_HELPER_PORT` for the app and helper, or install with `-PortsPrefix 553` / `--ports-prefix 553` for a second Supabase stack.                           |
| PowerShell blocks the scripts                        | Use `powershell -ExecutionPolicy Bypass -File ...`, or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.                                                                            |

---

## Privacy

- Everything lives in a Postgres database in Docker on your computer. Nothing is uploaded to a third-party server and there is no telemetry.
- Meeting text is sent to Claude (Anthropic) because that is how it is analysed, exactly like using Claude yourself. Wispr Flow's own terms apply to your recordings.
- Sessions tagged as private (therapy, family, personal) stay out of every business view, Ask and the MCP server. The Private page unlocks with Windows Hello or Touch ID.
- Notes emails are off by default. Review mode only ever mails you; sending to clients is a separate switch.
- The demo dataset is fictional.

---

## Stopping and removing

**Log out:** Settings, Account and data, Log out. Your data stays on this computer.

**Stop for now** (nothing is deleted):

```sh
bash scripts/run.sh stop          # Windows: powershell -ExecutionPolicy Bypass -File scripts\run.ps1 stop
npx supabase stop                 # also stop the database (data is kept)
npm run auto:uninstall            # turn off background sync
```

**Remove completely:**

```sh
bash scripts/uninstall.sh              # asks you to type DELETE
bash scripts/uninstall.sh --dry-run    # only shows what would be deleted
bash scripts/uninstall.sh --keep-code  # delete the data but keep the folder
```

Windows: `powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1` with `-DryRun`, `-KeepCode` or `-Yes`. You can also use Settings, Account and data, "Remove from this computer", or `/meeting-crm:uninstall` in Claude Code.

This deletes the local database (every meeting, person, promise, note and transcript), the app and helper, the background jobs, the `meeting-crm` MCP registration, caches and logs, and the install folder. It does not touch your Claude account, the Wispr Flow connector or your recordings in Wispr Flow: disconnect Wispr Flow in claude.ai (Settings, Connectors) and sign Claude Code out with `/logout` if you want to.

---

## Development

```sh
npm run dev                  # the web app only (Vite)
npm run agent:helper         # the agent helper only
npm run typecheck
npm run test:unit:app        # unit tests
npm run test:unit:functions  # edge function tests
```

Code map:

- `src/components/atomic-crm/wispr/` — the meeting screens (home, meetings, Ask, promises, setup wizard, private, builder)
- `supabase/functions/_shared/pipeline/` — the meeting analysis pipeline, shared by the edge functions and the agent helper
- `supabase/functions/` — edge functions (`ingest-meeting`, `wispr-ai`, `embed`, `mcp`, ...)
- `scripts/agent-helper/` — the local helper; `platform.ts` holds all OS-specific code
- `scripts/wispr-sync/` — Wispr Flow sync
- `scripts/auto/` — background jobs and notes emails
- `scripts/mcp/` — the MCP server
- `scripts/seed/` — demo and seed data loader
- `product.config.ts` — product name and public links

Never commit real meeting data, `.run/`, `.env*.local` or `supabase/signing_keys.json` (all are in `.gitignore`).

---

## Licence and credits

Meeting CRM was built by Divy Kairoth and is MIT licensed, see [LICENSE.md](LICENSE.md). It is built on:

- [Atomic CRM](https://github.com/marmelab/atomic-crm) by Marmelab, MIT licence, Copyright (c) Marmelab.
- [shadcn/ui](https://ui.shadcn.com) components, MIT licence, Copyright (c) shadcn.
- [shadcn-admin-kit](https://github.com/marmelab/shadcn-admin-kit) and react-admin by Marmelab, MIT licence.

The original licence notices are kept in LICENSE.md and must stay in every copy.
