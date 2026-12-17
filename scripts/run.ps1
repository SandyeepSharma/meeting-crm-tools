# Start, stop or check the local app (Vite) and the agent helper on Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\run.ps1 start|stop|status
# Ports: VITE_PORT (default 5173), AGENT_HELPER_PORT (default 8766). Logs and pids live in .run\.
# The macOS and Linux version is scripts/run.sh.
param([ValidateSet('start', 'stop', 'status')][string]$Command = 'status')
$ErrorActionPreference = 'Continue'   # native tools write to stderr; we check exit codes instead

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$VitePort = if ($env:VITE_PORT) { $env:VITE_PORT } else { '5173' }
$HelperPort = if ($env:AGENT_HELPER_PORT) { $env:AGENT_HELPER_PORT } else { '8766' }
$RunDir = Join-Path $Root '.run'
New-Item -ItemType Directory -Force -Path $RunDir | Out-Null

function Test-Ok([string]$Exe, [string[]]$ArgList) { & $Exe @ArgList *> $null; return ($LASTEXITCODE -eq 0) }
function PidFile([string]$Name) { Join-Path $RunDir "$Name.pid" }
function Get-RunPid([string]$Name) {
  $f = PidFile $Name
  if (-not (Test-Path $f)) { return $null }
  $id = (Get-Content $f -Raw).Trim()
  if ($id -and (Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue)) { return [int]$id }
  return $null
}
function Start-One([string]$Name, [string[]]$NodeArgs) {
  $running = Get-RunPid $Name
  if ($running) { Write-Output "$Name already running (pid $running)"; return }
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { Write-Error 'node was not found on PATH. Install Node 22 or newer.'; exit 1 }
  # Start-Process joins arguments with spaces, so quote any that contain one.
  $quoted = $NodeArgs | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }
  $log = Join-Path $RunDir "$Name.log"
  $err = Join-Path $RunDir "$Name.err.log"
  $p = Start-Process -FilePath $node -ArgumentList $quoted -WorkingDirectory $Root -WindowStyle Hidden `
    -RedirectStandardOutput $log -RedirectStandardError $err -PassThru
  Set-Content -Path (PidFile $Name) -Value $p.Id -NoNewline
  Write-Output "$Name started (pid $($p.Id)), log .run\$Name.log"
}

switch ($Command) {
  'start' {
    if (-not (Test-Ok 'docker' @('info'))) { Write-Error 'Docker is not running. Start Docker Desktop first.'; exit 1 }
    if (-not (Test-Ok 'npx.cmd' @('supabase', 'status'))) { & npx.cmd supabase start; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
    Start-One 'vite' @('node_modules/vite/bin/vite.js', '--port', $VitePort, '--strictPort')
    $env:AGENT_HELPER_PORT = $HelperPort
    $env:CRM_BASE_URL = "http://localhost:$VitePort"
    Start-One 'helper' @('--experimental-strip-types', '--no-warnings', 'scripts/agent-helper/server.ts')
    Write-Output "App: http://localhost:$VitePort   Helper: http://127.0.0.1:$HelperPort"
  }
  'stop' {
    foreach ($n in 'vite', 'helper') {
      $id = Get-RunPid $n
      if ($id) {
        # vite: with its children (esbuild). helper: only itself, so an uninstall it started keeps running.
        if ($n -eq 'vite') { & taskkill.exe /PID $id /T /F *> $null } else { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
        Write-Output "$n stopped"
      }
      Remove-Item -Force -ErrorAction SilentlyContinue (PidFile $n)
    }
    Write-Output 'Supabase is left running. Stop it with: npx supabase stop'
  }
  'status' {
    foreach ($n in 'vite', 'helper') {
      $id = Get-RunPid $n
      if ($id) { Write-Output "$n running (pid $id)" } else { Write-Output "$n stopped" }
    }
    if (Test-Ok 'npx.cmd' @('supabase', 'status')) { Write-Output 'supabase running' } else { Write-Output 'supabase stopped' }
  }
}
