# Local network continuity and recovery

The CBT currently runs as one API server with one PostgreSQL database. A Windows service can restart the API after a software crash, but a failed server computer or database disk still takes the system offline. A spare computer with a tested restore is the practical recovery option for a school LAN; it is a recovery server, not automatic failover.

## Reduce interruptions

1. Put the server computer, router/switch, and Wi-Fi access point on a UPS. Connect the server by Ethernet where possible and reserve its LAN address in the router so student devices keep using the same URL.
2. Install the CBT as a Windows service after building it. The service installer configures automatic startup, PostgreSQL dependency, and restart after a process crash:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\deployment\install-service.ps1
   ```
   Use an elevated PowerShell prompt. Confirm the service is running and check `http://<server-ip>:3000/api/health` from a second device.
3. Configure a nightly backup to an external drive and run one immediately before each exam session. The backup account must be able to connect to PostgreSQL non-interactively (use PostgreSQL's protected `pgpass.conf`, not a password in the task command):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\backup\schedule-backup.ps1 -BackupDir "E:\cbt-backups" -DailyTime "22:00"
   powershell -ExecutionPolicy Bypass -File scripts\backup\backup.ps1 -BackupDir "E:\cbt-backups"
   ```
   Verify the backup file exists and has a recent timestamp. Keep a second copy of backups disconnected from the server when practical.
4. Keep a tested spare Windows computer available with the same release build, PostgreSQL, certificates, environment configuration, and a reserved LAN address. Store secrets securely; never copy private keys into chat or commit them to source control.

## If the app stops responding during an exam

1. Stop students from refreshing repeatedly or opening a second attempt. Keep the server powered on; do not reinstall or restore the database while students may still be submitting.
2. From the server, open `http://localhost:3000/api/health`. If it fails, check the Windows services `DarussaadaCBT` and PostgreSQL, then inspect `logs\cbt.err.log` and Windows Event Viewer. Restart the CBT service once PostgreSQL is healthy.
3. Confirm health from a student device using the reserved server address. If the server or disk has failed, switch to the prepared spare and restore the latest verified backup. Record the backup time so staff know which submissions may need checking or re-entry.
4. After recovery, staff should review attempt and score records before continuing. The recovery point is the timestamp of the last successful backup; entries after that point may need reconciliation.

## Restore a backup

First prove the backup can be read on a separate recovery computer or isolated scratch database. Do not point this procedure at the live school database during a drill.

```powershell
createdb -U postgres -O cbt_app cbt_restore_test
pg_restore -U cbt_app -d cbt_restore_test --no-owner "E:\cbt-backups\darussaada_cbt-YYYYMMDD-HHMMSS.dump"
```

For an actual recovery, stop the CBT service, preserve a copy of the damaged database files for investigation, restore into the intended database, then start the service and check `/api/health` plus staff/student sign-in. Confirm the selected database and backup before any destructive database replacement. A recovery drill must use only a disposable test database.

## Limits

Automatic restart repairs an API process crash; it does not protect against power loss, router failure, disk failure, or corruption. Backups reduce data loss but do not provide instant failover. For an exam day, the UPS, stable LAN address, running-service check, and fresh backup should all be confirmed before students enter the exam.
