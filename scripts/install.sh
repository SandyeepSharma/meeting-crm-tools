#!/usr/bin/env bash
# One-command installer for macOS and Linux (WSL2 included). On Windows use scripts/install.ps1.
#   bash scripts/install.sh                      # interactive
#   curl -fsSL <raw url>/scripts/install.sh | bash
# Flags (all optional, they skip the matching question):
#   --dir PATH            where to install (default ~/meeting-crm; if you run it inside a checkout, that checkout)
#   --repo URL            git url or local path to clone from (default: REPO_URL below)
#   --name "First Last"   your name        --email you@example.com
#   --wispr-name NAME     what Wispr Flow calls you in transcripts
#   --launchd | --auto    also turn on automatic sync now (launchd on macOS, systemd timers or cron on Linux;
#                         otherwise the setup wizard offers it)
#   --dry-run             only check the requirements and print what would happen
#   --no-open             do not open the browser
#   --no-mcp              do not register the meeting-crm MCP server in Claude Code
#   --ports-prefix 553    use a second Supabase stack on 553xx ports (for testing next to another install)
#   --project-id ID       Supabase project id (default: slug of the product name)
#   --vite-port N  --helper-port N
set -euo pipefail

REPO_URL_DEFAULT="https://github.com/kairothq/meeting-crm" # placeholder, set when the public repo exists
SLUG="meeting-crm"
WISPR_SIGNUP_URL="https://ref.wisprflow.ai/divykairoth/oct" # the author's referral link, same as product.config.ts
DIR=""; REPO="$REPO_URL_DEFAULT"; NAME=""; EMAIL=""; WISPR_NAME=""; LAUNCHD=""; OPEN=1
PREFIX=""; PROJECT_ID=""; VITE_PORT=5173; HELPER_PORT=8766; DRY=0; MCP=1
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2;; --repo) REPO="$2"; shift 2;; --name) NAME="$2"; shift 2;;
    --email) EMAIL="$2"; shift 2;; --wispr-name) WISPR_NAME="$2"; shift 2;;
    --launchd|--auto) LAUNCHD=yes; shift;; --no-mcp) MCP=0; shift;; --no-open) OPEN=0; shift;; --dry-run) DRY=1; shift;;
    --ports-prefix) PREFIX="$2"; shift 2;; --project-id) PROJECT_ID="$2"; shift 2;;
    --vite-port) VITE_PORT="$2"; shift 2;; --helper-port) HELPER_PORT="$2"; shift 2;;
    *) echo "unknown flag $1" >&2; exit 2;;
  esac
done

say() { printf '\n== %s\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }
ask() { # var prompt default
  local v="${!1:-}"; [ -n "$v" ] && return
  if [ -t 0 ] || [ -e /dev/tty ]; then read -r -p "$2${3:+ [$3]}: " v </dev/tty || true; fi
  printf -v "$1" '%s' "${v:-${3:-}}"
}

OS="$(uname)"
open_url() { if [ "$OS" = Darwin ]; then open "$1"; elif command -v xdg-open >/dev/null; then xdg-open "$1" >/dev/null 2>&1; elif command -v wslview >/dev/null; then wslview "$1"; else return 1; fi; }
hint() { if [ "$OS" = Darwin ]; then echo "$1"; else echo "$2"; fi; }

say "1/9 Checking requirements"
command -v git >/dev/null || die "git is missing. $(hint 'Install Xcode command line tools: xcode-select --install' 'Install it with your package manager, e.g. sudo apt install git')"
command -v node >/dev/null || die "Node 22+ is missing. $(hint 'Install it: brew install node' 'Install it from https://nodejs.org or with nvm (nvm install 22)')"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] || die "Node $NODE_MAJOR found, need 22 or newer (node --experimental-strip-types is used)."
command -v docker >/dev/null || die "Docker is missing. $(hint 'Install Docker Desktop or Colima (brew install colima docker && colima start).' 'Install Docker Engine (https://docs.docker.com/engine/install/) or Docker Desktop. On WSL2, turn on WSL integration in Docker Desktop.')"
docker info >/dev/null 2>&1 || die "Docker is installed but not running. $(hint 'Start Docker Desktop, or run: colima start' 'Start it: sudo systemctl start docker (and add yourself to the docker group), or open Docker Desktop.')"
command -v claude >/dev/null || echo "WARNING: the claude CLI was not found. The app works, but sync and AI features need Claude Code (https://claude.com/claude-code)."

# Wispr Flow records the calls, so without it there is nothing to fill the CRM with.
if [ "$(uname)" = Darwin ] && [ ! -d "/Applications/Wispr Flow.app" ] && [ ! -d "$HOME/Applications/Wispr Flow.app" ]; then
  echo "Wispr Flow was not found on this Mac. The CRM reads your calls from it, so you need an account (free to start)."
  echo "  Sign up: $WISPR_SIGNUP_URL   (the author's referral link)"
  if [ "$DRY" = 0 ] && [ "$OPEN" = 1 ] && [ -t 1 ]; then   # only when a person can answer
    WISPR_OPEN=""
    ask WISPR_OPEN "Open the sign up page now? You can finish it while this installs (Y/n)" "Y"
    case "$WISPR_OPEN" in n*|N*) ;; *) open_url "$WISPR_SIGNUP_URL" || true;; esac
  fi
fi

if [ "$DRY" = 1 ]; then
  say "Dry run: requirements are fine. A real run would now:"
  printf '  %s\n' "clone $REPO into ${DIR:-$HOME/$SLUG}" "npm install" "ask for your name and email, generate a password" \
    "npx supabase start, apply migrations, load the demo data, create your login" "start the app and the agent helper (scripts/run.sh start)" \
    "register the meeting-crm MCP server in Claude Code (skip with --no-mcp)" "open the browser at the setup wizard (/#/setup)"
  exit 0
fi

say "2/9 Getting the code"
if [ -z "$DIR" ]; then
  if [ -f "$(dirname "$0")/../package.json" ] && grep -q '"wispr:sync"' "$(dirname "$0")/../package.json" 2>/dev/null; then
    DIR="$(cd "$(dirname "$0")/.." && pwd)"
  else DIR="$HOME/$SLUG"; fi
fi
if [ -f "$DIR/package.json" ]; then echo "Using existing checkout at $DIR"
else git clone --depth 1 "$REPO" "$DIR"; fi
cd "$DIR"

say "3/9 Installing dependencies"
npm install --no-audit --no-fund

say "4/9 Your details"
ask NAME "Your name" "$(id -F 2>/dev/null || whoami)"
ask EMAIL "Your email (this is your login on this computer only)" ""
[ -n "$EMAIL" ] || die "An email is required."
ask WISPR_NAME "What does Wispr Flow call you in transcripts (your speaker name)?" "${NAME%% *}"
FIRST="${NAME%% *}"; LAST=""; [ "$NAME" != "$FIRST" ] && LAST="${NAME#* }"
# node, not `tr </dev/urandom | head`: with pipefail that pipe dies of SIGPIPE (exit 141)
PASSWORD="$(node -e 'process.stdout.write(require("crypto").randomBytes(12).toString("base64url"))')"

if [ -n "$PREFIX" ] || [ -n "$PROJECT_ID" ]; then
  say "Using a separate Supabase stack"
  PROJECT_ID="${PROJECT_ID:-$SLUG-$PREFIX}"
  sed -i.bak -E "s/^project_id = .*/project_id = \"$PROJECT_ID\"/" supabase/config.toml
  [ -n "$PREFIX" ] && sed -i.bak -E "s/^((port|shadow_port|smtp_port|pop3_port|vector_port) = )543([0-9]{2})/\1${PREFIX}\3/" supabase/config.toml
  rm -f supabase/config.toml.bak
fi

say "5/9 Starting the local database (first run downloads Docker images, a few minutes)"
# supabase/config.toml points at signing_keys.json, which is a secret and not in git. Make one on first run.
if [ ! -f supabase/signing_keys.json ]; then
  echo "[]" > supabase/signing_keys.json   # the CLI refuses to write the file unless it already exists
  npx supabase gen signing-key --algorithm ES256 || { rm -f supabase/signing_keys.json; die "Could not generate supabase/signing_keys.json"; }
  chmod 600 supabase/signing_keys.json
fi
npx supabase start ${SUPABASE_EXCLUDE:+-x "$SUPABASE_EXCLUDE"}
say "6/9 Applying migrations"
npx supabase migration up --local 2>&1 | tail -3 || true
STATUS="$(npx supabase status -o json 2>/dev/null | sed -n '/^{/,$p')"
jget() { printf '%s' "$STATUS" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[process.argv[1]]||""))' "$1"; }
cat > .env.development.local <<EOF
VITE_SUPABASE_URL=$(jget API_URL)
VITE_SB_PUBLISHABLE_KEY=$(jget PUBLISHABLE_KEY)
EOF

say "7/9 Loading the demo data and creating your login"
OWNER_EMAIL="$EMAIL" OWNER_FIRST_NAME="$FIRST" OWNER_LAST_NAME="$LAST" WISPR_ACCOUNT_NAME="$WISPR_NAME" SEED_PASSWORD="$PASSWORD" \
  node --experimental-strip-types --no-warnings scripts/seed/load.ts --demo --reset
mkdir -p .run
printf 'email: %s\npassword: %s\n' "$EMAIL" "$PASSWORD" > .run/login.txt && chmod 600 .run/login.txt

say "8/9 Starting the app and the agent helper"
VITE_PORT="$VITE_PORT" AGENT_HELPER_PORT="$HELPER_PORT" bash scripts/run.sh start
URL="http://localhost:$VITE_PORT"

say "9/9 Finishing up"
printf '{"reviewEmail":"%s","senderGmail":""}\n' "$EMAIL" > .run/owner.json && chmod 600 .run/owner.json
case "$LAUNCHD" in y*|Y*) npm run auto:install || echo "Could not install automatic sync now. The setup wizard can do it later.";; esac

# Let Claude Code (and any MCP app) use the CRM: meetings, promises, people, deals, Ask.
MCP_NOTE=""
if [ "$MCP" = 1 ] && command -v claude >/dev/null; then
  if claude mcp get meeting-crm >/dev/null 2>&1; then
    MCP_NOTE="MCP: a 'meeting-crm' server is already registered in Claude Code, left as it is (see docs/MCP.md)."
  elif claude mcp add -s user meeting-crm -e CRM_EMAIL="$EMAIL" -e CRM_PASSWORD="$PASSWORD" -- \
      "$(command -v node)" --experimental-strip-types --no-warnings "$PWD/scripts/mcp/server.ts" >/dev/null 2>&1; then
    MCP_NOTE="MCP: Claude Code can now use your CRM (server 'meeting-crm'). Try: \"use meeting-crm, what promises are late?\""
  else
    MCP_NOTE="MCP: could not register it automatically, see docs/MCP.md."
  fi
fi

[ "$OPEN" = 1 ] && open_url "$URL/#/setup" || true
cat <<EOF

Done. Open $URL/#/setup  (the setup wizard connects Claude, Wispr Flow and your calendar)
  Login:    $EMAIL
  Password: $PASSWORD   (also saved in $DIR/.run/login.txt)
Until you finish the wizard the app shows a demo dataset.
Stop: bash scripts/run.sh stop    Start again: bash scripts/run.sh start
Remove completely: bash scripts/uninstall.sh
${MCP_NOTE}
EOF
