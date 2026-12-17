---
name: uninstall
description: Remove Meeting CRM completely from this computer (database, background sync, Claude Code connection, caches and the install folder). Use when the user says "remove the CRM", "uninstall meeting crm", "delete everything" or runs /meeting-crm:uninstall.
---

# Uninstall Meeting CRM

This deletes the local database with every meeting, person, note and transcript. It cannot be undone, so always confirm first.

1. Find the install folder (default `~/meeting-crm`, or the checkout the user runs it from).
2. Show the plan without changing anything:

   ```sh
   bash scripts/uninstall.sh --dry-run                                         # macOS, Linux
   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -DryRun      # Windows
   ```

   If it says "Removal is turned off for this install", stop and tell the user. Do not delete the guard file.
3. Read the list back to the user in plain words and ask them to type DELETE to confirm. Mention they can use `--keep-code` (`-KeepCode` on Windows) to keep the folder.
4. Only after they typed DELETE, run it (add `--keep-code` if they asked):

   ```sh
   bash scripts/uninstall.sh --yes                                         # macOS, Linux
   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -Yes     # Windows
   ```

5. Tell them what is left in their own accounts: the Wispr Flow connector (claude.ai, Settings, Connectors, Disconnect) and their Claude login. Those are not deleted.

To only sign out, use Log out in the app. To only pause, use `/meeting-crm:stop`.
