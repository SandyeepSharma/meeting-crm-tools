# One-command installer for Windows (PowerShell 5.1 or 7). The macOS and Linux version is scripts/install.sh.
#   powershell -ExecutionPolicy Bypass -File scripts\install.ps1                 # interactive, inside a checkout
#   irm https://raw.githubusercontent.com/kairothq/meeting-crm/main/scripts/install.ps1 | iex
#   & ([scriptblock]::Create((irm <raw url>/scripts/install.ps1))) -Name "First Last" -Email you@example.com
# Parameters (all optional, they skip the matching question):
#   -Dir PATH            where to install (default ~\meeting-crm; if you run it inside a checkout, that checkout)
#   -Repo URL            git url or local path to clone from
#   -Name "First Last"   your name        -Email you@example.com
#   -WisprName NAME      what Wispr Flow calls you in transcripts
#   -Auto                also turn on automatic sync now (Task Scheduler; otherwise the setup wizard offers it)
#   -DryRun              only check the requirements and print what would happen
#   -NoOpen              do not open the browser
#   -NoMcp               do not register the meeting-crm MCP server in Claude Code
#   -PortsPrefix 553     use a second Supabase stack on 553xx ports (for testing next to another install)
#   -ProjectId ID        Supabase project id (default: slug of the product name)
#   -VitePort N  -HelperPort N
param(
  [string]$Dir = '', [string]$Repo = 'https://github.com/kairothq/meeting-crm',
  [string]$Name = '', [string]$Email = '', [string]$WisprName = '',
  [switch]$Auto, [switch]$DryRun, [switch]$NoOpen, [switch]$NoMcp,
  [string]$PortsPrefix = '', [string]$ProjectId = '', [int]$VitePort = 5173, [int]$HelperPort = 8766
)
$ErrorActionPreference = 'Continue'   # native tools write to stderr; exit codes are checked instead
$Slug = 'meeting-crm'
$WisprSignupUrl = 'https://ref.wisprflow.ai/divykairoth/oct' # the author's referral link, same as product.config.ts
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Say([string]$m) { Write-Host ''; Write-Host "== $m" -ForegroundColor Cyan }
function Die([string]$m) { Write-Host "ERROR: $m" -ForegroundColor Red; exit 1 }
function Has([string]$cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Test-Ok([string]$Exe, [string[]]$ArgList) { & $Exe @ArgList *> $null; return ($LASTEXITCODE -eq 0) }
function Ask([string]$Current, [string]$Prompt, [string]$Default) {
  if ($Current) { return $Current }
  $label = if ($Default) { "$Prompt [$Default]" } else { $Prompt }
  $v = Read-Host $label
  if ($v) { return $v } else { return $Default }
}
function Write-Utf8([string]$Path, [string]$Text) { [System.IO.File]::WriteAllText($Path, $Text, $Utf8) }
function Lock-File([string]$Path) {
  # only you can read it (the Windows version of chmod 600)
  & icacls.exe $Path /inheritance:r /grant:r "$($env:USERNAME):(R,W)" *> $null
}

Say '1/9 Checking requirements'
if (-not (Has 'git')) { Die 'git is missing. Install Git for Windows: winget install Git.Git' }
if (-not (Has 'node')) { Die 'Node 22+ is missing. Install it: winget install OpenJS.NodeJS.LTS' }
# Parse `node -v` in PowerShell: Windows PowerShell 5.1 strips inner double quotes from native arguments, which broke node -p '...split(".")...'
$NodeMajor = 0; if ((& node -v) -match '^v(\d+)\.') { $NodeMajor = [int]$Matches[1] }
if ($NodeMajor -lt 22) { Die "Node $NodeMajor found, need 22 or newer (node --experimental-strip-types is used)." }
if (-not (Has 'docker')) { Die 'Docker is missing. Install Docker Desktop: winget install Docker.DockerDesktop' }
if (-not (Test-Ok 'docker' @('info'))) { Die 'Docker is installed but not running. Start Docker Desktop and wait until it says it is running.' }
if (-not (Has 'claude')) { Write-Host 'WARNING: the claude CLI was not found. The app works, but sync and AI features need Claude Code: irm https://claude.ai/install.ps1 | iex' -ForegroundColor Yellow }

# Wispr Flow records the calls, so without it there is nothing to fill the CRM with.
$wispr = $null
try { $wispr = Get-StartApps | Where-Object Name -like 'Wispr Flow*' | Select-Object -First 1 } catch { }
if (-not $wispr) {
  Write-Host 'Wispr Flow was not found on this PC. The CRM reads your calls from it, so you need an account (free to start).'
  Write-Host "  Sign up: $WisprSignupUrl   (the author's referral link)"
  if (-not $DryRun -and -not $NoOpen -and [Environment]::UserInteractive) {
    $a = Read-Host 'Open the sign up page now? You can finish it while this installs (Y/n)'
    if ($a -notmatch '^[nN]') { Start-Process $WisprSignupUrl }
  }
}

if ($DryRun) {
  Say 'Dry run: requirements are fine. A real run would now:'
  $target = if ($Dir) { $Dir } else { Join-Path $HOME $Slug }
  @("clone $Repo into $target", 'npm install', 'ask for your name and email, generate a password',
    'npx supabase start, apply migrations, load the demo data, create your login', 'start the app and the agent helper (scripts\run.ps1 start)',
    'register the meeting-crm MCP server in Claude Code (skip with -NoMcp)', 'open the browser at the setup wizard (/#/setup)') | ForEach-Object { Write-Host "  $_" }
  exit 0
}

Say '2/9 Getting the code'
if (-not $Dir) {
  $here = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { '' }
  if ($here -and (Test-Path (Join-Path $here 'package.json')) -and (Select-String -Quiet -SimpleMatch '"wispr:sync"' (Join-Path $here 'package.json'))) { $Dir = $here }
  else { $Dir = Join-Path $HOME $Slug }
}
if (Test-Path (Join-Path $Dir 'package.json')) { Write-Host "Using existing checkout at $Dir" }
else { & git clone --depth 1 $Repo $Dir; if ($LASTEXITCODE -ne 0) { Die "git clone failed" } }
Set-Location $Dir

Say '3/9 Installing dependencies'
& npm.cmd install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Die 'npm install failed' }

Say '4/9 Your details'
$defaultName = $env:USERNAME
try { Add-Type -AssemblyName System.DirectoryServices.AccountManagement; $dn = [System.DirectoryServices.AccountManagement.UserPrincipal]::Current.DisplayName; if ($dn) { $defaultName = $dn } } catch { }
$Name = Ask $Name 'Your name' $defaultName
$Email = Ask $Email 'Your email (this is your login on this computer only)' ''
if (-not $Email) { Die 'An email is required.' }
$First = ($Name -split ' ', 2)[0]
$Last = if ($Name -ne $First) { ($Name -split ' ', 2)[1] } else { '' }
$WisprName = Ask $WisprName 'What does Wispr Flow call you in transcripts (your speaker name)?' $First
# Generated in .NET, not node -e, for the same quoting reason: 12 random bytes as base64url (16 chars)
$pwBytes = New-Object byte[] 12; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($pwBytes)
$Password = [Convert]::ToBase64String($pwBytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')

if ($PortsPrefix -or $ProjectId) {
  Say 'Using a separate Supabase stack'
  if (-not $ProjectId) { $ProjectId = "$Slug-$PortsPrefix" }
  $cfgPath = Join-Path $Dir 'supabase\config.toml'
  $cfg = [System.IO.File]::ReadAllText($cfgPath)
  $cfg = $cfg -replace '(?m)^project_id = .*$', "project_id = `"$ProjectId`""
  if ($PortsPrefix) { $cfg = $cfg -replace '(?m)^((port|shadow_port|smtp_port|pop3_port|vector_port) = )543([0-9]{2})', ('${1}' + $PortsPrefix + '${3}') }
  Write-Utf8 $cfgPath $cfg
}

Say '5/9 Starting the local database (first run downloads Docker images, a few minutes)'
# supabase/config.toml points at signing_keys.json, which is a secret and not in git. Make one on first run.
$KeysFile = Join-Path $Dir 'supabase\signing_keys.json'
if (-not (Test-Path $KeysFile)) {
  Write-Utf8 $KeysFile "[]`n"   # the CLI refuses to write the file unless it already exists
  & npx.cmd supabase gen signing-key --algorithm ES256
  if ($LASTEXITCODE -ne 0) { Remove-Item $KeysFile -ErrorAction SilentlyContinue; Die 'Could not generate supabase\signing_keys.json' }
  Lock-File $KeysFile
}
if ($env:SUPABASE_EXCLUDE) { & npx.cmd supabase start -x $env:SUPABASE_EXCLUDE } else { & npx.cmd supabase start }
if ($LASTEXITCODE -ne 0) { Die 'npx supabase start failed. Is Docker Desktop running?' }
Say '6/9 Applying migrations'
& npx.cmd supabase migration up --local 2>&1 | Select-Object -Last 3
$raw = (& npx.cmd supabase status -o json 2>$null) -join "`n"
$Status = $raw.Substring([Math]::Max(0, $raw.IndexOf('{'))) | ConvertFrom-Json
Write-Utf8 (Join-Path $Dir '.env.development.local') "VITE_SUPABASE_URL=$($Status.API_URL)`nVITE_SB_PUBLISHABLE_KEY=$($Status.PUBLISHABLE_KEY)`n"

Say '7/9 Loading the demo data and creating your login'
$env:OWNER_EMAIL = $Email; $env:OWNER_FIRST_NAME = $First; $env:OWNER_LAST_NAME = $Last
$env:WISPR_ACCOUNT_NAME = $WisprName; $env:SEED_PASSWORD = $Password
& node --experimental-strip-types --no-warnings scripts/seed/load.ts --demo --reset
if ($LASTEXITCODE -ne 0) { Die 'Loading the demo data failed.' }
Remove-Item Env:SEED_PASSWORD
New-Item -ItemType Directory -Force -Path (Join-Path $Dir '.run') | Out-Null
$LoginFile = Join-Path $Dir '.run\login.txt'
Write-Utf8 $LoginFile "email: $Email`npassword: $Password`n"
Lock-File $LoginFile

Say '8/9 Starting the app and the agent helper'
$env:VITE_PORT = "$VitePort"; $env:AGENT_HELPER_PORT = "$HelperPort"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dir 'scripts\run.ps1') start
$Url = "http://localhost:$VitePort"

Say '9/9 Finishing up'
$OwnerFile = Join-Path $Dir '.run\owner.json'
Write-Utf8 $OwnerFile ('{"reviewEmail":"' + $Email + '","senderGmail":""}' + "`n")
Lock-File $OwnerFile
if ($Auto) {
  & node --experimental-strip-types --no-warnings scripts/auto/install.ts
  if ($LASTEXITCODE -ne 0) { Write-Host 'Could not install automatic sync now. The setup wizard can do it later.' }
}

# Let Claude Code (and any MCP app) use the CRM: meetings, promises, people, deals, Ask.
$McpNote = ''
if (-not $NoMcp -and (Has 'claude')) {
  if (Test-Ok 'claude' @('mcp', 'get', 'meeting-crm')) {
    $McpNote = "MCP: a 'meeting-crm' server is already registered in Claude Code, left as it is (see docs/MCP.md)."
  } else {
    $nodeExe = (Get-Command node).Source
    $server = Join-Path $Dir 'scripts\mcp\server.ts'
    if (Test-Ok 'claude' @('mcp', 'add', '-s', 'user', 'meeting-crm', '-e', "CRM_EMAIL=$Email", '-e', "CRM_PASSWORD=$Password", '--', $nodeExe, '--experimental-strip-types', '--no-warnings', $server)) {
      $McpNote = "MCP: Claude Code can now use your CRM (server 'meeting-crm'). Try: `"use meeting-crm, what promises are late?`""
    } else { $McpNote = 'MCP: could not register it automatically, see docs/MCP.md.' }
  }
}

if (-not $NoOpen) { Start-Process "$Url/#/setup" }
Write-Host @"

Done. Open $Url/#/setup  (the setup wizard connects Claude, Wispr Flow and your calendar)
  Login:    $Email
  Password: $Password   (also saved in $LoginFile)
Until you finish the wizard the app shows a demo dataset.
Stop: powershell -ExecutionPolicy Bypass -File scripts\run.ps1 stop    Start again: ... scripts\run.ps1 start
Remove completely: powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1
$McpNote
"@
