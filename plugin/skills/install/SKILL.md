---
name: install
description: Install the Meeting CRM on this computer (macOS, Linux or Windows) from scratch (checks Node, Docker and git, clones the repo, starts the local database, loads demo data, creates the login, starts the app and opens the setup wizard). Use when the user says "install the CRM", "set up meeting crm" or runs /meeting-crm:install.
---

# Install Meeting CRM

Goal: a working local app with the setup wizard open. Be brief with the user, ask only what is needed, never print passwords except the one login password at the end.

## 1. Check the requirements (no questions yet)

Find the OS first (`uname` on macOS and Linux; on Windows the shell is PowerShell or `$env:OS` is `Windows_NT`). Run these and fix what is missing before going on:

```sh
git --version
node -v        # must be 22 or newer
docker info    # must succeed (Docker Desktop, Colima or Docker Engine running)
```

- No git: macOS `xcode-select --install`; Linux `sudo apt install git` (or the distro's package manager); Windows `winget install Git.Git`.
- Node below 22 or missing: macOS `brew install node` (if Homebrew is missing, point to https://brew.sh); Linux https://nodejs.org or `nvm install 22`; Windows `winget install OpenJS.NodeJS.LTS`.
- Docker missing or not running: macOS `brew install colima docker && colima start` or Docker Desktop; Linux Docker Engine (`sudo systemctl start docker`, user in the `docker` group) or Docker Desktop; Windows Docker Desktop (`winget install Docker.DockerDesktop`, then open it). Wait until `docker info` works.
- Wispr Flow missing (macOS: no `/Applications/Wispr Flow.app`; Windows: not in the Start menu): the CRM reads calls from it, so ask the user to sign up at https://ref.wisprflow.ai/divykairoth/oct (free to start, tell them it is the author's referral link) and offer to open the page. Installing can continue meanwhile.
- 8 GB of RAM is enough, but warn that the first start downloads several Docker images (a few minutes).

## 2. Ask three things

1. Their name (first and last).
2. Their email (it becomes their login on this computer only).
3. What Wispr Flow calls them in transcripts (usually their first name).

## 3. Run the installer

If the current folder is already a checkout of this project (it has `scripts/install.sh`), use it. Otherwise the installer clones the repo into `~/meeting-crm`.

macOS and Linux (WSL2 too):

```sh
bash scripts/install.sh --name "<name>" --email "<email>" --wispr-name "<wispr name>"
# not in a checkout: curl -fsSL <raw url of scripts/install.sh> | bash -s -- --name ... --email ... --wispr-name ...
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Name "<name>" -Email "<email>" -WisprName "<wispr name>"
# not in a checkout: & ([scriptblock]::Create((irm <raw url of scripts/install.ps1>))) -Name ... -Email ... -WisprName ...
```

The installer has its own progress output. It can take 5 to 10 minutes the first time. If a step fails, read the error, fix the cause (usually Docker not running or a port in use) and run the same command again; it is safe to repeat.

## 4. Hand over

Tell the user, in two or three lines: the app is at http://localhost:5173/#/setup, their login email and the generated password (also saved in `.run/login.txt`), and that the wizard connects Claude, Wispr Flow and their calendar. Mention `/meeting-crm:start` and `/meeting-crm:stop`.
