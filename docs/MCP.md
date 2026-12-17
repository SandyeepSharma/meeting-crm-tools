# Meeting CRM as an MCP server

Lets any MCP app on this computer (Claude Code, Claude Desktop, Cursor, other agents) use the CRM.

Run: `npm run mcp` (stdio). The local Supabase stack must be up (`npx supabase start`); `ask` also needs the agent helper (`npm run agent:helper`).

Register: the installer does this for you when Claude Code is installed (skip with `--no-mcp`). By hand:
- Claude Code: `claude mcp add -s user meeting-crm -- node --experimental-strip-types --no-warnings "<repo>/scripts/mcp/server.ts"`
- Windows: the same, with the full path to `node.exe` and a Windows path to `server.ts`, e.g. `claude mcp add -s user meeting-crm -- "C:\Program Files\nodejs\node.exe" --experimental-strip-types --no-warnings "C:\Users\you\meeting-crm\scripts\mcp\server.ts"`.
- Claude Desktop: add to `claude_desktop_config.json` (macOS `~/Library/Application Support/Claude/`, Windows `%APPDATA%\Claude\`) under `mcpServers` with `command` = full path to node, the same `args`, and an `env.PATH` that includes node, npx and docker.

Tools:
- Read: `overview` (late promises, follow-ups due, upcoming and recent calls, open deals), `ask` (the app's Ask with sources), `search`, `list_meetings`, `get_meeting` (optional transcript, capped at 60k characters), `list_promises`, `find_people`, `get_person`, `list_deals`.
- Write: `add_promise`, `update_promise` (done, reopen, snooze, due date), `set_follow_up`, `add_note`.

Safety: private meetings and promises from them are never returned. No tool deletes anything, sends email or writes to Wispr. Every result carries an `app_link` into the CRM. Login for `ask`: `CRM_EMAIL` / `CRM_PASSWORD` env, else the local default.
