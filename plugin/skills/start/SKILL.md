---
name: start
description: Start the Meeting CRM app and its local helper (and the database if it is stopped). Use for "start the CRM", "open my CRM" or /meeting-crm:start.
---

# Start Meeting CRM

From the install folder (default `~/meeting-crm`, or the current folder if it has `scripts/run.sh`):

```sh
bash scripts/run.sh start                                         # macOS, Linux
powershell -ExecutionPolicy Bypass -File scripts\run.ps1 start   # Windows
```

This checks Docker, starts the local Supabase stack if needed, then the app (Vite) and the agent helper. Then open http://localhost:5173/ (`open` on macOS, `xdg-open` on Linux, `start` on Windows). If Docker is not running, say so and how to start it (Docker Desktop, `colima start`, or `sudo systemctl start docker` on Linux).
