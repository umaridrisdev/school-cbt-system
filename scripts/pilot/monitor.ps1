<#
  Samples the server every few seconds while students are testing and writes a CSV, then prints a summary.
  Run it in its own PowerShell window on the server BEFORE the test and press Ctrl+C when the test ends.

    $env:PGPASSWORD = "<cbt_app password>"      # optional, enables the database-connection column
    powershell -ExecutionPolicy Bypass -File scripts\pilot\monitor.ps1

  Note: the CPU and memory counter names below are the English ones. On a non-English Windows,
  run `typeperf -q Processor` / `typeperf -q Memory` and substitute the local names.
#>
param(
  [string]$OutFile = ".\pilot-metrics-$(Get-Date -Format yyyyMMdd-HHmmss).csv",
  [int]$IntervalSec = 5,
  [int]$Port = 3000,
  [string]$Url = "http://localhost:3000/api/health",
  [string]$PgBin = "",
  [string]$DbUser = "cbt_app",
  [string]$DbName = "darussaada_cbt"
)

if (-not $PgBin -or -not (Test-Path $PgBin)) {
  $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    $PgBin = Split-Path -Parent $cmd.Source
  } else {
    $found = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue | Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1
    if ($found) { $PgBin = Join-Path $found.FullName "bin" } else { $PgBin = "C:\Program Files\PostgreSQL\16\bin" }
  }
}

"time,cpu_pct,free_mem_mb,node_mb,postgres_mb,tcp_established,db_connections,health_ms,api_rss_mb" | Out-File $OutFile -Encoding ascii
Write-Host "Sampling every $IntervalSec s to $OutFile - press Ctrl+C to stop and see the summary."

function Get-MB($name) {
  $sum = (Get-Process $name -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum
  if ($sum) { [math]::Round($sum / 1MB) } else { 0 }
}

try {
  while ($true) {
    $c = Get-Counter '\Processor(_Total)\% Processor Time', '\Memory\Available MBytes' -ErrorAction SilentlyContinue
    $cpu = -1; $free = -1
    if ($c) {
      $cpu  = [math]::Round(($c.CounterSamples | Where-Object { $_.Path -like '*processor time' }).CookedValue, 1)
      $free = [math]::Round(($c.CounterSamples | Where-Object { $_.Path -like '*available mbytes' }).CookedValue)
    }
    $tcp = @(Get-NetTCPConnection -LocalPort $Port -State Established -ErrorAction SilentlyContinue).Count

    $dbc = -1
    try {
      $out = & "$PgBin\psql.exe" -U $DbUser -h localhost -d $DbName -t -A -w -c "select count(*) from pg_stat_activity where datname = current_database()" 2>$null
      if ($LASTEXITCODE -eq 0 -and $out) { $dbc = [int]($out | Select-Object -First 1) }
    } catch { }

    $ms = -1; $rss = -1
    try {
      $sw = [Diagnostics.Stopwatch]::StartNew()
      $h = Invoke-RestMethod $Url -TimeoutSec 3
      $sw.Stop()
      $ms = [math]::Round($sw.Elapsed.TotalMilliseconds)
      if ($h.rssMb) { $rss = $h.rssMb }
    } catch { }

    $line = "{0},{1},{2},{3},{4},{5},{6},{7},{8}" -f (Get-Date -Format s), $cpu, $free, (Get-MB 'node'), (Get-MB 'postgres'), $tcp, $dbc, $ms, $rss
    Add-Content $OutFile $line -Encoding ascii
    Write-Host $line
    Start-Sleep -Seconds $IntervalSec
  }
}
finally {
  $rows = Import-Csv $OutFile
  if ($rows) {
    $max = { param($col) ($rows | ForEach-Object { [double]$_.$col } | Measure-Object -Maximum).Maximum }
    $min = { param($col) ($rows | Where-Object { [double]$_.$col -ge 0 } | ForEach-Object { [double]$_.$col } | Measure-Object -Minimum).Minimum }
    Write-Host ""
    Write-Host "=== Summary ($($rows.Count) samples) ==="
    Write-Host ("Peak CPU:                 {0} %" -f (& $max 'cpu_pct'))
    Write-Host ("Lowest free memory:       {0} MB" -f (& $min 'free_mem_mb'))
    Write-Host ("Peak node memory:         {0} MB" -f (& $max 'node_mb'))
    Write-Host ("Peak postgres memory:     {0} MB" -f (& $max 'postgres_mb'))
    Write-Host ("Peak TCP connections:     {0}" -f (& $max 'tcp_established'))
    Write-Host ("Peak DB connections:      {0}   (-1 = not measured)" -f (& $max 'db_connections'))
    Write-Host ("Slowest /api/health:      {0} ms   (-1 = no answer)" -f (& $max 'health_ms'))
    Write-Host "CSV saved to $OutFile"
  }
}
