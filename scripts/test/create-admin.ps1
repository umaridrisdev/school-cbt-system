$ErrorActionPreference = 'Stop'
$secure = Read-Host 'Enter a password for the TEST administrator (12+ characters)' -AsSecureString
$ptr = [IntPtr]::Zero
try {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $env:TEST_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ($env:TEST_ADMIN_PASSWORD.Length -lt 12) { throw 'Password must be at least 12 characters.' }
  & npm.cmd exec -w @cbt/api -- tsx ../../scripts/create-test-admin.ts
  if ($LASTEXITCODE -ne 0) { throw 'Test administrator setup failed.' }
}
finally {
  Remove-Item Env:TEST_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  if ($secure) { $secure.Dispose() }
}
