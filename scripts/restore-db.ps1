param(
  [Parameter(Mandatory=$true)]
  [string]$BackupFile,
  [string]$TargetDb = $env:POSTGRES_DB,
  [string]$DbUser = $env:POSTGRES_USER,
  [string]$Container = "truelysell-postgres",
  [switch]$ConfirmRestore,
  [switch]$AllowProduction
)

if (-not (Test-Path $BackupFile)) {
  Write-Error "Backup file not found: $BackupFile"
  exit 1
}

$fileInfo = Get-Item $BackupFile
if ($fileInfo.Length -le 0) {
  Write-Error "Backup file is empty: $BackupFile"
  exit 1
}

$head = (Get-Content $BackupFile -TotalCount 20) -join "`n"
if ($head -notmatch "PostgreSQL database dump|SET |CREATE TABLE") {
  Write-Error "Backup file does not appear to be a valid PostgreSQL SQL dump: $BackupFile"
  exit 1
}

if (-not $TargetDb -or -not $DbUser) {
  Write-Error "Refusing to restore: target database (-TargetDb / POSTGRES_DB) and user (-DbUser / POSTGRES_USER) must be explicitly identified."
  exit 1
}

if (($TargetDb -match "prod") -and (-not $AllowProduction)) {
  Write-Error "Refusing to restore into production-named database '$TargetDb' without -AllowProduction."
  exit 1
}

Write-Host "=== DATABASE RESTORE TARGET ==="
Write-Host "Container : $Container"
Write-Host "Database  : $TargetDb"
Write-Host "User      : $DbUser"
Write-Host "Backup    : $BackupFile ($($fileInfo.Length) bytes)"
Write-Host "==============================="

if (-not $ConfirmRestore) {
  $reply = Read-Host "WARNING: This will overwrite '$TargetDb'. Type '$TargetDb' to confirm"
  if ($reply -ne $TargetDb) {
    Write-Error "Restore aborted: confirmation did not match '$TargetDb'."
    exit 1
  }
}

Get-Content $BackupFile -Raw | docker exec -i $Container psql -v ON_ERROR_STOP=1 -U $DbUser -d $TargetDb
if ($LASTEXITCODE -ne 0) {
  Write-Error "Database restore failed."
  exit 1
}

Write-Host "Database '$TargetDb' restored successfully from $BackupFile"
