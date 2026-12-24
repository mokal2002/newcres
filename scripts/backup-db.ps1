param(
  [string]$OutDir = "backups",
  [string]$Container = "truelysell-postgres",
  [string]$DbUser = $env:POSTGRES_USER,
  [string]$DbName = $env:POSTGRES_DB
)

if (-not $DbUser) { $DbUser = "truelysell" }
if (-not $DbName) { $DbName = "truelysell" }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $OutDir "$DbName-$timestamp.sql"

Write-Host "Creating PostgreSQL backup from container='$Container' db='$DbName' user='$DbUser'..."
docker exec $Container pg_dump -U $DbUser -d $DbName --clean --if-exists > $outFile
if ($LASTEXITCODE -ne 0) {
  Write-Error "Database backup failed."
  exit 1
}

$size = (Get-Item $outFile).Length
if ($size -le 0) {
  Write-Error "Backup file is empty: $outFile"
  exit 1
}

Write-Host "Database backup created ($size bytes): $outFile"
