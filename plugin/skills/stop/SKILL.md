---
name: stop
description: Stop the Meeting CRM app and helper. Optionally stop the database too. Use for "stop the CRM" or /meeting-crm:stop.
---

# Stop Meeting CRM

From the install folder (default `~/meeting-crm`):

```sh
bash scripts/run.sh stop                                         # macOS, Linux
powershell -ExecutionPolicy Bypass -File scripts\run.ps1 stop   # Windows
```

This stops the app and the helper and leaves the database running. If the user also wants the database and Docker containers stopped to free memory, run `npx supabase stop` (data is kept; never add `--no-backup` unless they ask to delete everything). Automatic background sync keeps trying while the database is down, so mention `npm run auto:uninstall` if they want it off.
