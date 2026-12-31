# HTTPS certificate setup

`apps/api/src/server.ts` wraps the Express app in Node's `https.createServer` when `HTTPS_ENABLED=true` and the configured certificate and key exist. Set `COOKIE_SECURE=true` at the same time. The app then sends HSTS; trust proxy remains disabled.

## Generate certificates for the school LAN

From the project directory, generate the CA and server certificate using the server PC's fixed LAN IPv4 address:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deployment\generate-ssl.ps1 -OutputDir certs\school-lan-2026 -ServerIp 192.168.1.20
```

Replace the example IP with the server PC's reserved address. In `apps/api/.env`, set:

```dotenv
HTTPS_ENABLED=true
SSL_CERT_PATH="C:\path\to\repo\certs\school-lan-2026\server.crt"
SSL_KEY_PATH="C:\path\to\repo\certs\school-lan-2026\server.key"
COOKIE_SECURE=true
```

Restart the API and use `https://192.168.1.20:3000` (or the DNS name included in the certificate).

## Trust the CA on student and teacher PCs

Copy **only** `certs\school-lan-2026\ca.crt` to each client PC using a trusted removable drive or school file share. On each student and teacher PC, open an elevated PowerShell and run:

```powershell
certutil.exe -addstore -f Root C:\SchoolSetup\ca.crt
```

Remove the copied file after installation. The CA private key (`ca.key`) and server private key (`server.key`) stay on the server and must never be distributed. To remove the CA later, use `certmgr.msc` as an administrator and remove the School CBT Root CA from Trusted Root Certification Authorities.

## Local proof

The isolated HTTPS smoke check generates a disposable certificate under ignored `certs/test-https`, starts Express on port 3443 against `darussaada_cbt_test`, verifies the certificate using that CA, checks HSTS and a Secure session cookie, then confirms plain HTTP is rejected:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deployment\generate-ssl.ps1 -OutputDir certs\test-https -ServerIp 127.0.0.1
npm run test:https
```
