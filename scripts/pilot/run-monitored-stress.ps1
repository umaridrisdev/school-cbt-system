param(
  [string]$Think = '2,6'
)

$ErrorActionPreference = 'Stop'
if ($Think -notmatch '^\d+(\.\d+)?,\d+(\.\d+)?$') { throw 'Think must be two non-negative seconds values, for example 2,6.' }
$testEnvPath = Join-Path (Get-Location) 'apps/api/.env.test'
$line = Get-Content -LiteralPath $testEnvPath | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { throw 'Missing test DATABASE_URL' }
$rawUrl = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
$dbUrl = [Uri]$rawUrl
$databaseName = [Uri]::UnescapeDataString($dbUrl.AbsolutePath.TrimStart('/'))
$databaseUser = [Uri]::UnescapeDataString($dbUrl.UserInfo.Split(':', 2)[0])
Write-Host "Database: $databaseName"
if ($databaseName -ne 'darussaada_cbt_test' -or $databaseUser -ne 'cbt_test') { throw 'Refusing stress run outside the isolated test database' }

$tag = Get-Date -Format 'yyyyMMdd-HHmmss'
$csvPath = "docs/stress-monitor-$tag.csv"
$monitorLog = "docs/stress-monitor-$tag-monitor.log"
$reportPath = "pilot-load-stress-$tag.json"
$monitor = $null
[byte[]]$secretBytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($secretBytes)
$env:PILOT_PASSWORD = [Convert]::ToBase64String($secretBytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
$env:PGPASSWORD = [Uri]::UnescapeDataString($dbUrl.UserInfo.Split(':', 2)[1])
[Array]::Clear($secretBytes, 0, $secretBytes.Length)

try {
  & npm.cmd run pilot:seed -- --cleanup
  if ($LASTEXITCODE -ne 0) { throw 'Pilot fixture cleanup failed on the isolated test database' }
  $seedOutput = & npm.cmd run pilot:seed -- --students 60 --questions 40 --minutes 30 2>&1
  $examId = $null
  foreach ($outputLine in $seedOutput) {
    Write-Host $outputLine
    if ($outputLine -match '^\s*Main Exam ID:\s*([\da-f-]+)') { $examId = $Matches[1] }
  }
  if ($LASTEXITCODE -ne 0 -or -not $examId) { throw 'Pilot seed failed or did not report its exam identifier' }

  $monitorArgs = @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/pilot/monitor.ps1',
    '-OutFile', $csvPath, '-IntervalSec', '2', '-Port', '3001',
    '-Url', 'http://localhost:3001/api/health', '-DbUser', 'cbt_test', '-DbName', 'darussaada_cbt_test'
  )
  $monitor = Start-Process -WindowStyle Hidden -PassThru -FilePath powershell.exe -WorkingDirectory (Get-Location).Path `
    -RedirectStandardOutput $monitorLog -RedirectStandardError "$monitorLog.err" -ArgumentList $monitorArgs
  $deadline = (Get-Date).AddSeconds(20)
  while (-not (Test-Path -LiteralPath $csvPath) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
  if (-not (Test-Path -LiteralPath $csvPath)) { throw 'Monitor did not create its CSV' }

  & npm.cmd run pilot:load -- --base http://127.0.0.1:3001 --exam $examId --students 60 --think $Think --out $reportPath
  if ($LASTEXITCODE -ne 0) { throw 'Load test failed; report contains the details' }
  & npm.cmd run pilot:verify -- --exam $examId
  if ($LASTEXITCODE -ne 0) { throw 'Pilot verification failed' }
}
finally {
  if ($monitor -and -not $monitor.HasExited) { Stop-Process -Id $monitor.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:PILOT_PASSWORD -ErrorAction SilentlyContinue
  [Array]::Clear($secretBytes, 0, $secretBytes.Length)
  $rng.Dispose()
}

$rows = Import-Csv -LiteralPath $csvPath
function Get-MaxValue([string]$column) {
  $values = @($rows | ForEach-Object { [double]$_.$column } | Where-Object { $_ -ge 0 })
  if ($values.Count) { return ($values | Measure-Object -Maximum).Maximum }
  return 'not measured'
}
function Get-MinValue([string]$column) {
  $values = @($rows | ForEach-Object { [double]$_.$column } | Where-Object { $_ -ge 0 })
  if ($values.Count) { return ($values | Measure-Object -Minimum).Minimum }
  return 'not measured'
}
$report = Get-Content -LiteralPath $reportPath -Raw | ConvertFrom-Json
Write-Host "Monitor CSV: $csvPath"
Write-Host "Monitor samples: $($rows.Count)"
Write-Host "Peak CPU: $(Get-MaxValue 'cpu_pct') %"
Write-Host "Lowest free memory: $(Get-MinValue 'free_mem_mb') MB"
Write-Host "Peak node memory: $(Get-MaxValue 'node_mb') MB"
Write-Host "Peak postgres memory: $(Get-MaxValue 'postgres_mb') MB"
Write-Host "Peak DB connections: $(Get-MaxValue 'db_connections')"
Write-Host "Slowest /api/health: $(Get-MaxValue 'health_ms') ms"
Write-Host "Stress JSON: $reportPath"
Write-Host "Students: $($report.students); seconds: $($report.seconds); requests: $($report.totalReq); request error rate: $($report.errorRate)"
Write-Host "Saves acknowledged: $($report.counters.saveAcks); retries: $($report.counters.saveRetries); lost: $($report.counters.saveLost); failed students: $($report.counters.fatal)"
