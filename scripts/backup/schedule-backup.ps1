<#
.SYNOPSIS
  Registers a Windows Task Scheduler job to run backup.ps1 nightly and before exams.
.DESCRIPTION
  Usage:
    powershell -ExecutionPolicy Bypass -File scripts\backup\schedule-backup.ps1 -BackupDir "D:\cbt-backups"
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [Parameter(Mandatory = $true)][string]$BackupDir,
  [string]$TaskName = "SchoolCbtBackup",
  [string]$DailyTime = "22:00",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backupScript = Join-Path $scriptDir "backup.ps1"

if (-not (Test-Path $backupScript)) {
  throw "backup.ps1 not found at $backupScript"
}

Write-Host "Registering scheduled task '$TaskName' to run daily at $DailyTime..."
Write-Host "Target backup directory: $BackupDir"

if ($DryRun -or $WhatIfPreference) {
  Write-Host "DRY RUN: would register '$TaskName' using '$backupScript' with daily schedule '$DailyTime'."
  Write-Host "DRY RUN: target folder is '$BackupDir'. No task or backup folder was created."
  return
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -WindowStyle Hidden -File `"$backupScript`" -BackupDir `"$BackupDir`""
$trigger = New-ScheduledTaskTrigger -Daily -At $DailyTime
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Daily PostgreSQL backup for School CBT" -Force | Out-Null

Write-Host "Task '$TaskName' registered successfully!"
Write-Host "To view task status: Get-ScheduledTask -TaskName '$TaskName'"
Write-Host "To trigger backup immediately: Start-ScheduledTask -TaskName '$TaskName'"
