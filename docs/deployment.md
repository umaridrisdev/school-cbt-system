# Deployment (Windows 11, LAN)

## 1. Check what is installed
```powershell
node --version   # need v20 or v22 LTS
npm --version
psql --version   # PostgreSQL 16 recommended
git --version
```

## 2. Create the database
Edit the password in `scripts/deployment/create-database.sql`, then:
```powershell
psql -U postgres -f scripts/deployment/create-database.sql
```

## 3. Configure
```powershell
copy .env.example apps\api\.env
notepad apps\api\.env      # set DATABASE_URL password and SEED_ADMIN_PASSWORD
```

## 4. Install, migrate, seed, build
```powershell
npm install
npm run db:migrate -w @cbt/api -- --name init    # first time only: creates the migration
npm run db:seed
npm run build
npm start
```
Open `http://localhost:3000` on the server and sign in as `admin`. You will be asked to
choose a new password immediately.

### Upgrading from an earlier phase
Pull in the new files, then add a migration for the new tables and rebuild:
```powershell
npm install
npm run db:migrate -w @cbt/api -- --name phase3_attempts   # (use phase2_exams if you are coming from Phase 1)
npm run build
```
Restart the server afterwards. Back up the database first.

## 5. Let student PCs connect
1. Run `ipconfig` on the server and note the IPv4 address (e.g. 192.168.0.105).
2. In the ZTE K10 admin page, reserve that address for the server (DHCP reservation).
3. Allow the port on the private network only:
   ```powershell
   New-NetFirewallRule -DisplayName "CBT" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow
   ```
   Make sure the Wi-Fi network is set to **Private** in Windows network settings.
4. From another device on the same Wi-Fi open `http://<server-ip>:3000`.

## 6. HTTPS on the LAN (Recommended for Production)
By default, the system serves HTTP on `http://<server-ip>:3000` with `COOKIE_SECURE=false`. For production or when operating across multiple wireless access points, enable HTTPS:

1. Generate the local Root CA and TLS certificate:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\deployment\generate-ssl.ps1
   ```
   This generates `certs\ca.crt`, `certs\server.crt`, and `certs\server.key`.

2. Trust the Root CA on student PCs:
   On each client PC, run an Administrator command prompt:
   ```powershell
   certutil -addstore -f "Root" certs\ca.crt
   ```
   (Alternatively, import `ca.crt` into Chrome/Edge/Firefox under "Trusted Root Certification Authorities").

3. Enable HTTPS in `apps\api\.env`:
   ```ini
   HTTPS_ENABLED=true
   SSL_CERT_PATH="certs/server.crt"
   SSL_KEY_PATH="certs/server.key"
   COOKIE_SECURE=true
   ```

4. Restart the server (`npm start`). Express serves with strict HSTS and secure cookies on `https://<server-ip>:3000`.

*Note: For isolated pilot testing on a dedicated offline ZTE K10 router, HTTP fallback remains fully supported with `HTTPS_ENABLED=false` and `COOKIE_SECURE=false`.*

## 7. Scheduled Backups (Task Scheduler)
To ensure exam integrity, backups should be taken nightly and before every exam session to an external USB drive:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup\schedule-backup.ps1 -BackupDir "D:\cbt-backups" -DailyTime "22:00"
```

To run an on-demand manual backup:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup\backup.ps1 -BackupDir "D:\cbt-backups"
```

To verify database restore drills, use:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\pilot\recovery-drill.ps1
```

## 8. Keep it running (Windows Service)
Install NSSM (https://nssm.cc), then from an administrator PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\deployment\install-service.ps1
```
It registers the server as a service that starts at boot (after PostgreSQL) and restarts itself after a crash,
with logs in `logs\`. Also set Windows **Active hours** so updates cannot reboot the machine during an exam.
Check `http://<server-ip>:3000/api/health` from another PC. The pilot steps are in `docs/pilot-runbook.md`.
