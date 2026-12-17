#!/usr/bin/env bash
# Start, stop or check the local app (Vite) and the agent helper. Usage: scripts/run.sh start|stop|status
# Ports: VITE_PORT (default 5173), AGENT_HELPER_PORT (default 8766). Logs and pids live in .run/.
set -euo pipefail
cd "$(dirname "$0")/.."
VITE_PORT="${VITE_PORT:-5173}"
HELPER_PORT="${AGENT_HELPER_PORT:-8766}"
mkdir -p .run

alive() { [ -f ".run/$1.pid" ] && kill -0 "$(cat ".run/$1.pid")" 2>/dev/null; }

start_one() { # name, command...
  local name="$1"; shift
  if alive "$name"; then echo "$name already running (pid $(cat ".run/$name.pid"))"; return; fi
  nohup "$@" >".run/$name.log" 2>&1 &
  echo $! >".run/$name.pid"
  echo "$name started (pid $!), log .run/$name.log"
}

case "${1:-status}" in
  start)
    if ! docker info >/dev/null 2>&1; then echo "Docker is not running. Start Docker Desktop or Colima first." >&2; exit 1; fi
    npx supabase status >/dev/null 2>&1 || npx supabase start
    start_one vite npx vite --port "$VITE_PORT" --strictPort
    AGENT_HELPER_PORT="$HELPER_PORT" CRM_BASE_URL="http://localhost:$VITE_PORT" \
      start_one helper node --experimental-strip-types --no-warnings scripts/agent-helper/server.ts
    echo "App: http://localhost:$VITE_PORT   Helper: http://127.0.0.1:$HELPER_PORT"
    ;;
  stop)
    for n in vite helper; do
      if alive "$n"; then kill "$(cat ".run/$n.pid")" && echo "$n stopped"; fi
      rm -f ".run/$n.pid"
    done
    echo "Supabase is left running. Stop it with: npx supabase stop"
    ;;
  status)
    for n in vite helper; do alive "$n" && echo "$n running (pid $(cat ".run/$n.pid"))" || echo "$n stopped"; done
    npx supabase status >/dev/null 2>&1 && echo "supabase running" || echo "supabase stopped"
    ;;
  *) echo "usage: scripts/run.sh start|stop|status" >&2; exit 2 ;;
esac
