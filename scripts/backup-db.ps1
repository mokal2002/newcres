param(
  [string]$OutDir = "backups"
)

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $OutDir "crescent-$timestamp.sql"

docker exec truelysell-postgres pg_dump -U truelysell -d truelysell --clean --if-exists > $outFile
if ($LASTEXITCODE -ne 0) {
  Write-Error "Database backup failed."
  exit 1
}

Write-Host "Database backup created: $outFile"
