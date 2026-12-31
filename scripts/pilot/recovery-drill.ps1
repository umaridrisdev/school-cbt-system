<#
  Proves that a backup can actually be restored: dumps the configured source database, restores it into
  a scratch database, compares row counts for important tables, then removes the scratch database.
  Run it when no exam is in progress (counts are compared against the source database).

    powershell -ExecutionPolicy Bypass -File scripts\pilot\recovery-drill.ps1 -BackupDir "E:\cbt-backups"

  The script prompts once for the PostgreSQL administrator password, exposes it only as PGPASSWORD
  to child PostgreSQL commands in this process, and clears it in a finally block.
#>
param(
  [Parameter(Mandatory = $true)][string]$BackupDir,
  [string]$DbName = "darussaada_cbt",
  [string]$AdminUser = "postgres",
  [string]$PgBin = "",
  [string]$Scratch = "cbt_restore_drill"
)
$ErrorActionPreference = "Stop"

if ([string]::Equals($Scratch, $DbName, [StringComparison]::OrdinalIgnoreCase)) {
  throw "Refusing recovery drill because the scratch database name matches the source database name."
}
if (Test-Path Env:PGPASSWORD) { throw "Unset PGPASSWORD before starting this recovery drill." }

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

function Invoke-Sql($db, $user, $sql) {
  # Passing SQL through a file avoids Windows quoting problems with "Table" names.
  $tmp = New-TemporaryFile
  Set-Content -Path $tmp -Value $sql -Encoding ascii
  try {
    $out = & "$PgBin\psql.exe" -U $user -h localhost -d $db -w -t -A -f $tmp
    if ($LASTEXITCODE -ne 0) { throw "psql failed ($db)" }
    ($out | Select-Object -First 1).Trim()
  } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}

$secureAdminPassword = Read-Host "PostgreSQL administrator password for $AdminUser" -AsSecureString
$passwordPointer = [IntPtr]::Zero
try {
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureAdminPassword)
  $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)

  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $dump = Join-Path $BackupDir "$DbName-drill-$stamp.dump"

  Write-Host "1/4 Backing up $DbName ..."
  & "$PgBin\pg_dump.exe" -U $AdminUser -h localhost -w -Fc -f $dump $DbName
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
  $sizeMb = [math]::Round((Get-Item $dump).Length / 1MB, 2)
  Write-Host "    wrote $dump ($sizeMb MB)"

  Write-Host "2/4 Restoring into scratch database $Scratch ..."
  Invoke-Sql "postgres" $AdminUser "DROP DATABASE IF EXISTS $Scratch;" | Out-Null
  Invoke-Sql "postgres" $AdminUser "CREATE DATABASE $Scratch;" | Out-Null
  $sw = [Diagnostics.Stopwatch]::StartNew()
  & "$PgBin\pg_restore.exe" -U $AdminUser -h localhost -w -d $Scratch --no-owner $dump
  $restoreExit = $LASTEXITCODE
  $sw.Stop()

  Write-Host "3/4 Comparing row counts ..."
  $tables = "User", "Session", "Class", "Subject", "Enrollment", "Question", "QuestionOption", "Exam", "ExamQuestion", "Attempt", "Answer", "AuditLog"
  $bad = 0
  foreach ($t in $tables) {
    $countSql = 'select count(*) from "' + $t + '";'
    $live = Invoke-Sql $DbName $AdminUser $countSql
    $copy = Invoke-Sql $Scratch $AdminUser $countSql
    $ok = ($live -eq $copy)
    if (-not $ok) { $bad++ }
    Write-Host ("    {0,-16} live {1,8}   restored {2,8}   {3}" -f $t, $live, $copy, $(if ($ok) { "ok" } else { "MISMATCH" }))
  }

  Write-Host "4/4 Removing scratch database ..."
  Invoke-Sql "postgres" $AdminUser "DROP DATABASE IF EXISTS $Scratch;" | Out-Null

  Write-Host ""
  if ($restoreExit -eq 0 -and $bad -eq 0) {
    Write-Host ("PASS - backup restored in {0:N1} s and every table matches." -f $sw.Elapsed.TotalSeconds) -ForegroundColor Green
  } else {
    Write-Host "FAIL - restore exit code $restoreExit, $bad table(s) differ. Do NOT rely on this backup." -ForegroundColor Red
    exit 1
  }
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
  if ($secureAdminPassword) { $secureAdminPassword.Dispose() }
}
