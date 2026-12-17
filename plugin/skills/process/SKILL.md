---
name: process
description: Analyse or re-analyse a meeting in the CRM (people, promises, recap, scorecard). Use for "re-run the analysis", "process meeting 12", "analyse my unprocessed calls" or /meeting-crm:process.
---

# Analyse meetings

The agent helper must be running (`/meeting-crm:start`). It runs the analysis one meeting at a time using the user's Claude.

Re-analyse one meeting (replace 12 with the meeting id from the URL `#/meetings/12/show`):

```sh
TOKEN=$(npx supabase status -o json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s.slice(s.indexOf("{"))).SECRET_KEY))')
curl -s -X POST http://127.0.0.1:8766/process -H "x-wispr-token: $TOKEN" -H 'content-type: application/json' -d '{"meeting_id": 12, "force": true}'
```

On Windows (PowerShell):

```powershell
$raw = (npx.cmd supabase status -o json) -join "`n"; $TOKEN = ($raw.Substring($raw.IndexOf('{')) | ConvertFrom-Json).SECRET_KEY
Invoke-RestMethod -Method Post http://127.0.0.1:8766/process -Headers @{ 'x-wispr-token' = $TOKEN } -ContentType 'application/json' -Body '{"meeting_id": 12, "force": true}'
```

Never print or echo `$TOKEN`. Add `"deep": true` for the slower, more detailed analysis. For all meetings that were synced but not analysed yet, run `npm run wispr:sync` (it queues them). Progress shows on the meeting page; a meeting takes a few minutes.
