#!/usr/bin/env bash
# Remove Meeting CRM from this computer. Usage: bash scripts/uninstall.sh [--yes] [--dry-run] [--keep-code]
#   --dry-run    print what would be deleted and stop (changes nothing)
#   --yes        skip the "type DELETE" question (the Settings button and the plugin skill ask first)
#   --keep-code  keep the install folder (code), still delete the database, jobs, caches and logs
# Deletes: the local database (every meeting, person, transcript and note), the background sync jobs of THIS
# install, the Claude Code MCP entry if it points at this install, caches, logs, and the folder itself.
# Does not touch: your Claude account, the Wispr Flow connector, any other install.
set -uo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
YES=0; DRY=0; KEEP=0
for a in "$@"; do
  case "$a" in
    --yes) YES=1;; --dry-run) DRY=1;; --keep-code) KEEP=1;;
    *) echo "unknown flag $a (use --yes, --dry-run, --keep-code)" >&2; exit 2;;
  esac
done

# Guard: an install that must never be removed carries this file.
if [ -e "$DIR/.no-uninstall" ]; then
  echo "Removal is turned off for this install ($DIR/.no-uninstall exists). Nothing was changed." >&2
  exit 1
fi

PROJECT_ID="$(sed -n -E 's/^project_id *= *"([^"]*)".*/\1/p' "$DIR/supabase/config.toml" 2>/dev/null | head -1)"
if [ -z "$PROJECT_ID" ]; then echo "Could not read project_id from $DIR/supabase/config.toml. Is this a Meeting CRM folder?" >&2; exit 1; fi
if [ "$PROJECT_ID" = "atomic-crm-demo" ] && [ "$DRY" = 0 ]; then
  echo "Refusing: project id atomic-crm-demo is protected." >&2; exit 1
fi

# Background sync jobs of this install.
# macOS: any ai.wisprcrm.* / ai.meeting-crm.* plist whose WorkingDirectory is this folder.
# Linux: systemd user timers or crontab lines that point at this folder (listed by scripts/auto/install.ts).
AGENTS="$HOME/Library/LaunchAgents"
JOBS=()
LINUX_JOBS=""
if [ "$(uname)" = Darwin ]; then
  for f in "$AGENTS"/ai.wisprcrm.*.plist "$AGENTS"/ai.meeting-crm.*.plist; do
    [ -f "$f" ] || continue
    grep -qF "<string>$DIR</string>" "$f" && JOBS+=("$f")
  done
elif command -v node >/dev/null 2>&1; then
  LINUX_JOBS="$(cd "$DIR" && node --experimental-strip-types --no-warnings scripts/auto/install.ts --list --this-install 2>/dev/null || true)"
fi
LOG_DIR="$HOME/Library/Logs"; [ "$(uname)" = Darwin ] || LOG_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/meeting-crm"

MCP_YES=0
if command -v claude >/dev/null 2>&1 && claude mcp get meeting-crm 2>/dev/null | grep -qF "$DIR"; then MCP_YES=1; fi

VOLUMES=""
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  VOLUMES="$(docker volume ls -q 2>/dev/null | grep -E "^supabase_.*_${PROJECT_ID}\$" || true)"
fi

echo "Meeting CRM at $DIR will be removed. This deletes:"
echo "  - the local database for project \"$PROJECT_ID\": all meetings, people, promises, notes and transcripts"
[ -n "$VOLUMES" ] && printf '      docker volume %s\n' $VOLUMES
echo "  - the app and agent helper (stopped first), logs and caches in $DIR/.run and $DIR/scripts/wispr-sync/cache"
if [ ${#JOBS[@]} -gt 0 ]; then printf '  - background sync job %s\n' ${JOBS[@]+"${JOBS[@]}"}
elif [ -n "$LINUX_JOBS" ]; then printf '%s\n' "$LINUX_JOBS" | sed 's/^/  - background sync job /'
else echo "  - background sync jobs: none found for this folder"; fi
[ "$MCP_YES" = 1 ] && echo "  - the Claude Code connection \"meeting-crm\" (claude mcp remove)" || echo "  - Claude Code connection: not registered for this folder"
if [ "$KEEP" = 1 ]; then echo "  - the install folder is KEPT (--keep-code)"; else echo "  - the install folder itself: $DIR"; fi
echo "Not touched: your Claude account, the Wispr Flow connector, other installs."

if [ "$DRY" = 1 ]; then echo; echo "Dry run: nothing was changed."; exit 0; fi

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker is not running, so the database cannot be deleted. Start Docker (or Colima) and run this again. Nothing was changed." >&2
  exit 1
fi

if [ "$YES" = 0 ]; then
  echo
  read -r -p "Type DELETE to remove everything above: " answer </dev/tty || answer=""
  if [ "$answer" != "DELETE" ]; then echo "Cancelled. Nothing was changed."; exit 1; fi
fi

main() {
  cd "$DIR" || exit 1
  echo; echo "== Stopping the app and helper"
  bash scripts/run.sh stop || true

  echo "== Removing background sync jobs"
  UID_NUM="$(id -u)"
  for f in ${JOBS[@]+"${JOBS[@]}"}; do
    label="$(basename "$f" .plist)"
    launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
    rm -f "$f" && echo "removed $label"
  done
  if [ -n "$LINUX_JOBS" ]; then node --experimental-strip-types --no-warnings scripts/auto/install.ts --uninstall --this-install || true; fi

  if [ "$MCP_YES" = 1 ]; then
    echo "== Removing the Claude Code connection"
    claude mcp remove meeting-crm -s user || true
  fi

  echo "== Deleting the database (project $PROJECT_ID)"
  npx --no-install supabase stop --no-backup || npx supabase stop --no-backup || true
  left="$(docker volume ls -q 2>/dev/null | grep -E "^supabase_.*_${PROJECT_ID}\$" || true)"
  if [ -n "$left" ]; then echo "$left" | xargs docker volume rm >/dev/null 2>&1 || true; fi

  echo "== Removing caches and logs"
  rm -rf "$DIR/.run" "$DIR/scripts/wispr-sync/cache" "$DIR/scripts/auto/state" "$DIR/.env.development.local"
  # the shared auto-sync log is only removed when no other install still has jobs
  if [ "$(uname)" = Darwin ]; then
    if ! ls "$AGENTS"/ai.wisprcrm.*.plist "$AGENTS"/ai.meeting-crm.*.plist >/dev/null 2>&1; then
      rm -f "$LOG_DIR/wisprcrm-auto.log" "$LOG_DIR/meeting-crm-auto.log"
    fi
  elif ! ls "${XDG_CONFIG_HOME:-$HOME/.config}"/systemd/user/meeting-crm-auto-*.service >/dev/null 2>&1 && ! crontab -l 2>/dev/null | grep -q "# meeting-crm-auto "; then
    rm -f "$LOG_DIR/meeting-crm-auto.log"
  fi

  cd "$HOME" || exit 1
  if [ "$KEEP" = 0 ]; then
    echo "== Deleting $DIR"
    rm -rf "$DIR"
  fi

  cat <<EOF

Meeting CRM has been removed from this computer.
Still in your own accounts (not deleted by this script):
  - The Wispr Flow connector: claude.ai > Settings > Connectors > Wispr Flow > Disconnect.
  - Your Claude login: run "claude" and use /logout, or sign out at claude.ai. Your Wispr Flow meetings are untouched.
EOF
}
main
exit $?
