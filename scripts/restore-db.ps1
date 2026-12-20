param(
  [Parameter(Mandatory=$true)]
  [string]$BackupFile
)

if (-not (Test-Path $BackupFile)) {
  Write-Error "Backup file not found: $BackupFile"
  exit 1
}

Get-Content $BackupFile -Raw | docker exec -i truelysell-postgres psql -U truelysell -d truelysell
if ($LASTEXITCODE -ne 0) {
  Write-Error "Database restore failed."
  exit 1
}

Write-Host "Database restored successfully from $BackupFile"
