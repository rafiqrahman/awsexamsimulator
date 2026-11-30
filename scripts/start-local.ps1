# Local-only Windows PowerShell launcher for AWS SAA-C03 Exam Simulator
# Binds strictly to 127.0.0.1 (loopback only — never exposed on LAN by default).

param(
  [int]$Port = 3000,
  [switch]$Dev
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

if (-not (Test-Path ".env")) {
  Write-Host "Creating .env from .env.example..." -ForegroundColor Yellow
  Copy-Item ".env.example" ".env"
}

if (-not (Test-Path ".local-data")) {
  New-Item -ItemType Directory -Force -Path ".local-data" | Out-Null
}

Write-Host "Applying SQLite migrations..." -ForegroundColor Cyan
npx prisma migrate deploy

Write-Host "Ensuring SAA-C03 Revision 1.1 blueprint metadata is seeded..." -ForegroundColor Cyan
npm run db:seed

$Url = "http://127.0.0.1:$Port"
Write-Host "Starting AWS SAA-C03 Simulator at $Url (loopback only)..." -ForegroundColor Green

if ($Dev) {
  npx next dev -H 127.0.0.1 -p $Port
} else {
  if (-not (Test-Path ".next")) {
    Write-Host "Building production bundle first..." -ForegroundColor Cyan
    npm run build
  }
  npx next start -H 127.0.0.1 -p $Port
}
