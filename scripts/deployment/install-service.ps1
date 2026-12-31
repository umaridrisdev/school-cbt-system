<#
  Installs the CBT server as a Windows service that starts at boot and restarts itself if it crashes.
  Run from an ELEVATED (administrator) PowerShell, after "npm install" and "npm run build".
  Needs NSSM (https://nssm.cc) - download nssm.exe once and put it on PATH.

    powershell -ExecutionPolicy Bypass -File scripts\deployment\install-service.ps1
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$Name = "SchoolCBT",
  [string]$Root = "",
  [string]$PgService = "",
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"

if (-not $Root) { $Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path }

if (-not $PgService -or -not (Get-Service $PgService -ErrorAction SilentlyContinue)) {
  $foundPg = Get-Service -Name "postgresql-x64-*" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($foundPg) { $PgService = $foundPg.Name } else { $PgService = "postgresql-x64-16" }
}

$node = (Get-Command node).Source
$api  = Join-Path $Root "apps\api"
$tsx  = Join-Path $Root "node_modules\tsx\dist\cli.mjs"
$logs = Join-Path $Root "logs"
if (-not (Test-Path $tsx)) { throw "Run 'npm install' first ($tsx not found)" }
if (-not (Test-Path (Join-Path $api ".env"))) { throw "apps\api\.env is missing" }
if (-not (Test-Path (Join-Path $Root "apps\web\dist\index.html"))) { throw "Run 'npm run build' first" }

$isDryRun = $DryRun -or $WhatIfPreference
if ($isDryRun) {
  Write-Host "DRY RUN: would create logs directory '$logs'."
  Write-Host "DRY RUN: would install service '$Name' with NSSM, Node '$node', and API directory '$api'."
  Write-Host "DRY RUN: would set automatic start, restart-on-failure, rotated logs, and PostgreSQL dependency '$PgService'."
  Write-Host "DRY RUN: would start service '$Name' and check http://localhost:3000/api/health."
  return
}

if (-not (Get-Command nssm -ErrorAction SilentlyContinue)) { throw "nssm.exe not found on PATH" }
New-Item -ItemType Directory -Force $logs | Out-Null

nssm install $Name $node "`"$tsx`" src\server.ts"
nssm set $Name AppDirectory $api
nssm set $Name DisplayName "School CBT System"
nssm set $Name Start SERVICE_AUTO_START
nssm set $Name AppEnvironmentExtra "NODE_ENV=production"
nssm set $Name AppExit Default Restart
nssm set $Name AppRestartDelay 5000
nssm set $Name AppStdout (Join-Path $logs "cbt.out.log")
nssm set $Name AppStderr (Join-Path $logs "cbt.err.log")
nssm set $Name AppRotateFiles 1
nssm set $Name AppRotateBytes 10485760
if (Get-Service $PgService -ErrorAction SilentlyContinue) { nssm set $Name DependOnService $PgService }
else { Write-Warning "PostgreSQL service '$PgService' not found - check the name in services.msc and set DependOnService manually." }

nssm start $Name
Start-Sleep -Seconds 5
try { Invoke-RestMethod "http://localhost:3000/api/health" | Out-Host } catch { Write-Warning "Service started but /api/health did not answer - see $logs" }
