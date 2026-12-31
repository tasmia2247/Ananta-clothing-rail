# Creates the PostgreSQL database and login for the Ananta portal on this computer.
#
# Run it once from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\setup-postgres.ps1
#
# It asks for the password of the PostgreSQL "postgres" superuser (set when PostgreSQL was installed),
# creates a login "ananta" with a new random password and a database "ananta" owned by it, and writes
# DATABASE_URL to .env in the project folder. .env is ignored by git; keep it private.
param(
    [string]$PgBin = "",
    [string]$DbHost = "localhost",
    [int]$Port = 5432,
    [string]$Database = "ananta",
    [string]$AppUser = "ananta",
    [string]$SuperUser = "postgres"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"

if (-not $PgBin) {
    $found = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue |
        Sort-Object { [int]($_.Name -replace '\D', '') } -Descending |
        ForEach-Object { Join-Path $_.FullName "bin" } |
        Where-Object { Test-Path (Join-Path $_ "psql.exe") } |
        Select-Object -First 1
    if (-not $found) { throw "psql.exe not found. Pass -PgBin 'C:\path\to\PostgreSQL\bin'." }
    $PgBin = $found
}
$psql = Join-Path $PgBin "psql.exe"

if ((Test-Path $envFile) -and (Select-String -Path $envFile -Pattern '^DATABASE_URL=' -Quiet)) {
    Write-Host "DATABASE_URL is already set in .env. Delete that line to run the setup again." -ForegroundColor Yellow
    exit 0
}

# Random password for the app login: letters and digits only, so it needs no escaping in the URL.
$chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789".ToCharArray()
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 24
$rng.GetBytes($bytes)
$appPassword = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })

Write-Host "Connecting to PostgreSQL at ${DbHost}:${Port} as '$SuperUser'." -ForegroundColor Cyan
Write-Host "Enter the '$SuperUser' password when psql asks for it (it is not stored)." -ForegroundColor Cyan

$sql = @"
DO `$`$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$AppUser') THEN
    ALTER ROLE "$AppUser" WITH LOGIN PASSWORD '$appPassword';
  ELSE
    CREATE ROLE "$AppUser" WITH LOGIN PASSWORD '$appPassword';
  END IF;
END `$`$;
SELECT 'CREATE DATABASE "$Database" OWNER "$AppUser" ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$Database') \gexec
ALTER DATABASE "$Database" OWNER TO "$AppUser";
"@
$sql | & $psql -h $DbHost -p $Port -U $SuperUser -d postgres -v ON_ERROR_STOP=1 -q
if ($LASTEXITCODE -ne 0) { throw "psql failed (exit code $LASTEXITCODE). Nothing was written to .env." }

$line = "DATABASE_URL=postgres://${AppUser}:${appPassword}@${DbHost}:${Port}/${Database}"
# UTF-8 without a byte-order mark (Windows PowerShell 5.1 adds one with -Encoding utf8, which breaks .env parsing).
$prefix = if ((Test-Path $envFile) -and ((Get-Content $envFile -Raw) -notmatch "(\r?\n)$") -and (Get-Item $envFile).Length -gt 0) { [Environment]::NewLine } else { "" }
[IO.File]::AppendAllText($envFile, "$prefix$line$([Environment]::NewLine)", (New-Object System.Text.UTF8Encoding($false)))
Write-Host ""
Write-Host "Done. Database '$Database' and login '$AppUser' are ready; DATABASE_URL was written to .env." -ForegroundColor Green
