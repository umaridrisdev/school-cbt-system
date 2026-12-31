# Database backup. Run from Task Scheduler (e.g. nightly and before every exam).
# Usage: powershell -File scripts\backup\backup.ps1 -BackupDir "E:\cbt-backups"
param(
  [Parameter(Mandatory = $true)][string]$BackupDir,   # use an EXTERNAL drive, not the app SSD
  [string]$DbName = "school_cbt",
  [string]$DbUser = "cbt_app",
  [string]$PgBin = "",
  [int]$KeepDays = 30
)
$ErrorActionPreference = "Stop"

if (-not $PgBin -or -not (Test-Path $PgBin)) {
  $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    $PgBin = Split-Path -Parent $cmd.Source
  } else {
    $found = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue | Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1
    if ($found) { $PgBin = Join-Path $found.FullName "bin" } else { $PgBin = "C:\Program Files\PostgreSQL\16\bin" }
  }
}

if (-not (Test-Path $BackupDir)) { throw "Backup folder not found: $BackupDir" }
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$file = Join-Path $BackupDir "$DbName-$stamp.dump"
# Password comes from the PGPASSWORD environment variable or %APPDATA%\postgresql\pgpass.conf
& "$PgBin\pg_dump.exe" -U $DbUser -h localhost -Fc -f $file $DbName
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
Get-ChildItem $BackupDir -Filter "$DbName-*.dump" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } | Remove-Item
Write-Host "Backup written: $file"
