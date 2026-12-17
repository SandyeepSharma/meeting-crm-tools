---
name: sync
description: Pull new meetings from Wispr Flow into the CRM and analyse them. Use for "sync my meetings", "pull my latest calls" or /meeting-crm:sync.
---

# Sync meetings

From the install folder (default `~/meeting-crm`). The app and database must be running (`/meeting-crm:start`).

```sh
npm run wispr:sync                      # new meetings since the last sync (at most 30 days back)
npm run wispr:sync -- --since 2026-11-01   # a specific start date
npm run wispr:sync -- --limit 2         # try it on two meetings first
npm run wispr:sync -- --no-process      # pull transcripts only, analyse later
```

It runs Claude Code headless with only the Wispr Flow read tools allowed, saves each meeting, then analyses it. Report how many meetings were seen and new, and any errors printed. If it says the Wispr Flow connector is missing, send the user to claude.ai, Settings, Connectors, to connect Wispr Flow (or to the in-app setup wizard at http://localhost:5173/#/setup). Wispr keeps about 30 days of history, so older calls cannot be pulled.
