<#
.SYNOPSIS
  Generates a local Certificate Authority (CA) and a TLS certificate for the CBT server (localhost and LAN IP).
.DESCRIPTION
  Creates:
    certs\ca.crt       - The Root CA certificate (distribute to student PCs / browsers to trust)
    certs\server.crt   - Server TLS certificate
    certs\server.key   - Server private key (unencrypted PEM)
#>
param(
  [string]$OutputDir = "certs",
  [string]$ServerIp = ""
)

$ErrorActionPreference = "Continue"

# Find OpenSSL
$openssl = (Get-Command openssl -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (-not $openssl) {
  $gitOpenssl = "C:\Program Files\Git\usr\bin\openssl.exe"
  if (Test-Path $gitOpenssl) { $openssl = $gitOpenssl }
}
if (-not $openssl) {
  throw "OpenSSL was not found. Please ensure Git for Windows is installed."
}

if (-not $ServerIp) {
  $ip = Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias "Wi-Fi*", "Ethernet*" -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike "169.254*" -and $_.IPAddress -notlike "127.*" } |
        Select-Object -ExpandProperty IPAddress -First 1
  if ($ip) { $ServerIp = $ip } else { $ServerIp = "127.0.0.1" }
}

Write-Host "Configuring certificates for localhost and IP: $ServerIp"
if (-not (Test-Path $OutputDir)) {
  New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

$caKey = Join-Path $OutputDir "ca.key"
$caCrt = Join-Path $OutputDir "ca.crt"
$serverKey = Join-Path $OutputDir "server.key"
$serverCsr = Join-Path $OutputDir "server.csr"
$serverCrt = Join-Path $OutputDir "server.crt"
$extFile = Join-Path $OutputDir "server.ext"
$cnf = New-TemporaryFile
Set-Content $cnf "[req]`ndistinguished_name = req_distinguished_name`nx509_extensions = v3_ca`n[req_distinguished_name]`n[v3_ca]`nbasicConstraints = critical,CA:TRUE`nkeyUsage = critical,keyCertSign,cRLSign`nsubjectKeyIdentifier = hash`nauthorityKeyIdentifier = keyid:always,issuer`n" -Encoding ascii

try {
  # 1. Generate CA key and certificate
  Write-Host "1/3 Generating Root CA..."
  & $openssl genrsa -out $caKey 2048 2>$null
  & $openssl req -x509 -new -nodes -key $caKey -sha256 -days 1825 -out $caCrt -subj "/C=NG/O=School CBT/CN=School CBT Root CA" -config $cnf -extensions v3_ca 2>$null

  # 2. Generate Server key and CSR
  Write-Host "2/3 Generating Server Key and Certificate Signing Request..."
  & $openssl genrsa -out $serverKey 2048 2>$null
  & $openssl req -new -key $serverKey -out $serverCsr -subj "/C=NG/O=School CBT/CN=cbt.lan" -config $cnf 2>$null

  # 3. Create extension file with Subject Alternative Names
  $extContent = @"
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, nonRepudiation, keyEncipherment, dataEncipherment
subjectAltName = @alt_names

[alt_names]
DNS.1 = localhost
DNS.2 = cbt.lan
IP.1 = 127.0.0.1
IP.2 = $ServerIp
"@
  Set-Content -Path $extFile -Value $extContent -Encoding ascii

  # 4. Sign the server certificate with the Root CA
  Write-Host "3/3 Signing Server Certificate..."
  & $openssl x509 -req -in $serverCsr -CA $caCrt -CAkey $caKey -CAcreateserial -out $serverCrt -days 730 -sha256 -extfile $extFile 2>$null

  # Cleanup temp CSR and EXT
  Remove-Item $serverCsr, $extFile -Force -ErrorAction SilentlyContinue

  Write-Host "Certificates generated successfully in folder '$OutputDir':"
  Write-Host "  CA Certificate:     $caCrt"
  Write-Host "  Server Certificate: $serverCrt"
  Write-Host "  Server Key:         $serverKey"
  Write-Host ""
  Write-Host "To enable HTTPS in production:"
  Write-Host "  1. In apps\api\.env set:"
  Write-Host "     HTTPS_ENABLED=true"
  Write-Host "     SSL_CERT_PATH=""certs/server.crt"""
  Write-Host "     SSL_KEY_PATH=""certs/server.key"""
  Write-Host "     COOKIE_SECURE=true"
  Write-Host "  2. On client PCs, run as Administrator to trust the Root CA:"
  Write-Host "     certutil -addstore -f ""Root"" $caCrt"
  Write-Host "  3. Restart the server (npm start)."
} finally {
  Remove-Item $cnf -Force -ErrorAction SilentlyContinue
}
