# Sets a new password for the PostgreSQL "postgres" superuser when the old one is forgotten.
#
# Run it in a PowerShell window opened with "Run as administrator", from the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\reset-postgres-password.ps1
#
# What it does:
#   1. Backs up pg_hba.conf (PostgreSQL's login rules) next to the original.
#   2. Adds one rule at the top that lets the "postgres" user connect from THIS computer only
#      (127.0.0.1 and ::1) without a password, and reloads PostgreSQL.
#   3. Runs psql's \password command: you type the new password twice. It is never shown or stored here.
#      With -RunSetup it instead runs scripts/setup-postgres.ps1 (creates the "ananta" database and login,
#      writes DATABASE_URL to .env), so no password has to be typed at all.
#   4. Puts the original pg_hba.conf back and reloads PostgreSQL, even if a step above failed.
param([string]$ServiceName = "", [switch]$RunSetup)
$ErrorActionPreference = "Stop"
$log = Join-Path (Split-Path -Parent $PSScriptRoot) "data\postgres-admin.log"
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
Start-Transcript -Path $log -Force | Out-Null

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Run this from a PowerShell window opened with 'Run as administrator'." }

# Find the PostgreSQL service and its data folder from the service command line (-D "...").
$svc = if ($ServiceName) { Get-CimInstance Win32_Service -Filter "Name='$ServiceName'" } else {
    Get-CimInstance Win32_Service | Where-Object { $_.Name -like "postgresql*" } | Sort-Object Name -Descending | Select-Object -First 1
}
if (-not $svc) { throw "No PostgreSQL Windows service found. Pass -ServiceName." }
if ($svc.PathName -notmatch '-D\s+"([^"]+)"' -and $svc.PathName -notmatch '-D\s+(\S+)') { throw "Could not read the data folder from: $($svc.PathName)" }
$dataDir = $Matches[1]
if ($svc.PathName -notmatch '^"?([^"]+\\bin)\\pg_ctl\.exe') { throw "Could not find the PostgreSQL bin folder from: $($svc.PathName)" }
$bin = $Matches[1]
$hba = Join-Path $dataDir "pg_hba.conf"
$backup = "$hba.before-password-reset"
$psql = Join-Path $bin "psql.exe"
$pgctl = Join-Path $bin "pg_ctl.exe"
Write-Host "PostgreSQL service: $($svc.Name)   data folder: $dataDir" -ForegroundColor Cyan

function Invoke-Reload {
    & $pgctl reload -D $dataDir | Out-Null
    Start-Sleep -Seconds 2
}

Copy-Item $hba $backup -Force
try {
    $original = Get-Content $hba -Raw
    $rule = "# TEMPORARY (reset-postgres-password.ps1): removed automatically`r`nhost all postgres 127.0.0.1/32 trust`r`nhost all postgres ::1/128 trust`r`n"
    Set-Content -Path $hba -Value ($rule + $original) -NoNewline -Encoding ascii
    Invoke-Reload
    if ($RunSetup) {
        & (Join-Path $PSScriptRoot "setup-postgres.ps1") -PgBin $bin
        if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw "Database setup failed (exit code $LASTEXITCODE)." }
    } else {
        Write-Host ""
        Write-Host "Type the NEW password for 'postgres' twice (nothing shows while you type)." -ForegroundColor Yellow
        & $psql -h localhost -U postgres -d postgres -w -c "\password postgres"
        if ($LASTEXITCODE -ne 0) { throw "psql failed (exit code $LASTEXITCODE); the password was not changed." }
        Write-Host "Password changed." -ForegroundColor Green
    }
}
finally {
    Copy-Item $backup $hba -Force
    Invoke-Reload
    Remove-Item $backup -Force
    Write-Host "Login rules restored: 'postgres' needs a password again." -ForegroundColor Cyan
}
Write-Host ""
if (-not $RunSetup) { Write-Host "Next, in the project folder (no admin needed):  npm run db:setup" -ForegroundColor Green }
Stop-Transcript | Out-Null
Start-Sleep -Seconds 8
