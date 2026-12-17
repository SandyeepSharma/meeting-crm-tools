# Remove Meeting CRM from this Windows PC. The macOS and Linux version is scripts/uninstall.sh.
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 [-Yes] [-DryRun] [-KeepCode]
#   -DryRun    print what would be deleted and stop (changes nothing)
#   -Yes       skip the "type DELETE" question (the Settings button and the plugin skill ask first)
#   -KeepCode  keep the install folder (code), still delete the database, jobs, caches and logs
# Deletes: the local database (every meeting, person, transcript and note), the Task Scheduler jobs of THIS
# install, the Claude Code MCP entry if it points at this install, caches, logs, and the folder itself.
# Does not touch: your Claude account, the Wispr Flow connector, any other install.
param([switch]$Yes, [switch]$DryRun, [switch]$KeepCode)
$ErrorActionPreference = 'Continue'

$Dir = Split-Path -Parent $PSScriptRoot
function Test-Ok([string]$Exe, [string[]]$ArgList) { & $Exe @ArgList *> $null; return ($LASTEXITCODE -eq 0) }
function Has([string]$cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

# Guard: an install that must never be removed carries this file.
if (Test-Path (Join-Path $Dir '.no-uninstall')) {
  Write-Error "Removal is turned off for this install ($Dir\.no-uninstall exists). Nothing was changed."; exit 1
}

$cfg = Join-Path $Dir 'supabase\config.toml'
$ProjectId = ''
if (Test-Path $cfg) { $m = Select-String -Path $cfg -Pattern '^project_id *= *"([^"]*)"' | Select-Object -First 1; if ($m) { $ProjectId = $m.Matches[0].Groups[1].Value } }
if (-not $ProjectId) { Write-Error "Could not read project_id from $cfg. Is this a Meeting CRM folder?"; exit 1 }
if ($ProjectId -eq 'atomic-crm-demo' -and -not $DryRun) { Write-Error 'Refusing: project id atomic-crm-demo is protected.'; exit 1 }

Set-Location $Dir
$Jobs = @()
if (Has 'node') { $Jobs = @(& node --experimental-strip-types --no-warnings scripts/auto/install.ts --list --this-install 2>$null | Where-Object { $_ }) }

$McpYes = $false
if (Has 'claude') { $out = (& claude mcp get meeting-crm 2>$null) -join "`n"; if ($LASTEXITCODE -eq 0 -and $out.ToLower().Contains($Dir.ToLower())) { $McpYes = $true } }

$DockerUp = (Has 'docker') -and (Test-Ok 'docker' @('info'))
$Volumes = @()
if ($DockerUp) { $Volumes = @(& docker volume ls -q 2>$null | Where-Object { $_ -match "^supabase_.*_$([regex]::Escape($ProjectId))$" }) }

Write-Output "Meeting CRM at $Dir will be removed. This deletes:"
Write-Output "  - the local database for project `"$ProjectId`": all meetings, people, promises, notes and transcripts"
$Volumes | ForEach-Object { Write-Output "      docker volume $_" }
Write-Output "  - the app and agent helper (stopped first), logs and caches in $Dir\.run and $Dir\scripts\wispr-sync\cache"
if ($Jobs.Count) { $Jobs | ForEach-Object { Write-Output "  - background sync task $_" } } else { Write-Output '  - background sync jobs: none found for this folder' }
if ($McpYes) { Write-Output '  - the Claude Code connection "meeting-crm" (claude mcp remove)' } else { Write-Output '  - Claude Code connection: not registered for this folder' }
if ($KeepCode) { Write-Output '  - the install folder is KEPT (-KeepCode)' } else { Write-Output "  - the install folder itself: $Dir" }
Write-Output 'Not touched: your Claude account, the Wispr Flow connector, other installs.'

if ($DryRun) { Write-Output ''; Write-Output 'Dry run: nothing was changed.'; exit 0 }

if (-not $DockerUp) {
  Write-Error 'Docker is not running, so the database cannot be deleted. Start Docker Desktop and run this again. Nothing was changed.'; exit 1
}

if (-not $Yes) {
  Write-Output ''
  $answer = Read-Host 'Type DELETE to remove everything above'
  if ($answer -cne 'DELETE') { Write-Output 'Cancelled. Nothing was changed.'; exit 1 }
}

Write-Output ''; Write-Output '== Stopping the app and helper'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dir 'scripts\run.ps1') stop

Write-Output '== Removing background sync jobs'
if ($Jobs.Count) { & node --experimental-strip-types --no-warnings scripts/auto/install.ts --uninstall --this-install }

if ($McpYes) {
  Write-Output '== Removing the Claude Code connection'
  & claude mcp remove meeting-crm -s user
}

Write-Output "== Deleting the database (project $ProjectId)"
& npx.cmd --no-install supabase stop --no-backup
if ($LASTEXITCODE -ne 0) { & npx.cmd supabase stop --no-backup }
$left = @(& docker volume ls -q 2>$null | Where-Object { $_ -match "^supabase_.*_$([regex]::Escape($ProjectId))$" })
foreach ($v in $left) { & docker volume rm $v *> $null }

Write-Output '== Removing caches and logs'
foreach ($p in '.run', 'scripts\wispr-sync\cache', 'scripts\auto\state', '.env.development.local') {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $Dir $p)
}
# the shared auto-sync log is only removed when no other install still has tasks
$stillThere = Test-Ok 'schtasks' @('/Query', '/TN', '\MeetingCRM\auto-tick')
if (-not $stillThere) {
  $logs = Join-Path $(if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }) 'meeting-crm\logs'
  Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $logs 'meeting-crm-auto.log')
}

Set-Location $HOME
if (-not $KeepCode) {
  Write-Output "== Deleting $Dir"
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $Dir
  if (Test-Path $Dir) { Write-Output "Some files in $Dir are still in use. Close any editor or terminal open there, then delete the folder by hand." }
}

Write-Output @'

Meeting CRM has been removed from this computer.
Still in your own accounts (not deleted by this script):
  - The Wispr Flow connector: claude.ai > Settings > Connectors > Wispr Flow > Disconnect.
  - Your Claude login: run "claude" and use /logout, or sign out at claude.ai. Your Wispr Flow meetings are untouched.
'@
