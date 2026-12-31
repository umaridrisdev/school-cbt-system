# School CBT System — Installation Guide

This guide installs the system on a Windows server for use by computers on the same local network.

## Requirements

- Windows 11 (Windows 10 should also work)
- Node.js 20 or 22 LTS
- PostgreSQL 16 or newer
- PowerShell

Verify the tools:

```powershell
node --version
npm --version
psql --version
```

## Install the project

Copy or clone this repository to the server, then open PowerShell in the project folder:

```powershell
npm.cmd install
```

## Configure the database

1. Open `scripts/deployment/create-database.sql`.
2. Replace `CHANGE_ME_STRONG_PASSWORD` with a strong database password.
3. Run it as the PostgreSQL administrator:

```powershell
psql -U postgres -f scripts\deployment\create-database.sql
```

Create the application configuration:

```powershell
Copy-Item .env.example apps\api\.env
notepad apps\api\.env
```

Set the database password in `DATABASE_URL` and set a temporary `SEED_ADMIN_PASSWORD`.
Never commit or share `apps/api/.env`.

## Migrate, seed, and build

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run build
```

The seed command creates the first administrator and a default school profile named `Your School`.
The administrator can change the school name, logo, motto, address, grading scale, classes, subjects,
staff, students, and exams from the admin portal.

## Start the server

```powershell
npm.cmd start
```

On the server, open `http://localhost:3000`. Other computers on the same network should open
`http://SERVER-IP:3000`, where `SERVER-IP` is the server's IPv4 address from `ipconfig`.

## Windows firewall

Run PowerShell as Administrator on the server:

```powershell
New-NetFirewallRule -DisplayName "School CBT" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow
```

Ensure the network is set to **Private**.

## Optional HTTPS and automatic startup

For LAN HTTPS, use `scripts/deployment/generate-ssl.ps1`, trust the generated CA certificate on
client computers, and enable the HTTPS settings in `apps/api/.env`. For automatic startup, install
NSSM and run `scripts/deployment/install-service.ps1` from an elevated PowerShell window.

## Updating the system

Back up the PostgreSQL database first, then:

```powershell
git pull
npm.cmd install
npm.cmd run db:deploy
npm.cmd run build
Restart-Service SchoolCBT
```

Do not copy `node_modules`, `.env` files, `dist`, `logs`, `test-results`, `uploads`, or `certs` from
one installation to another unless you intentionally want to transfer those local runtime files.
