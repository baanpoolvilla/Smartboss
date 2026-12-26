# Copy a full backup (database + attached files) from the server to this PC.
#   powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1
#   add -KeepDays 31 -Unattended for the daily scheduled task: never asks for a password and
#   deletes copies older than KeepDays, only after a new copy has been saved.
#   add -IncludeSecrets to also save /etc/smartboss/smartboss.env (passwords and encryption keys;
#   without it encrypted fields such as bank accounts cannot be restored). Keep that file private.
# Needs: ssh access to the server as root. Does not change or delete anything except
# writing a new database dump in /var/backups/smartboss (same as the nightly job).
param(
  [string]$Server = "root@68.183.237.13",
  [string]$OutDir = "D:\SmartBoss-backup",
  [string]$Key = "$env:USERPROFILE\.ssh\smartboss_do",
  [int]$KeepDays = 0,
  [switch]$Unattended,
  [switch]$IncludeSecrets
)
$ErrorActionPreference = "Stop"
$identity = ""
if (Test-Path $Key) { $identity = "-i `"$Key`"" }

if ($Unattended) { $identity += " -o BatchMode=yes -o ConnectTimeout=30" }

New-Item -ItemType Directory -Force $OutDir | Out-Null
$file = Join-Path $OutDir ("smartboss-{0}.tar.gz" -f (Get-Date -Format "yyyyMMdd-HHmm"))
$extra = ""
if ($IncludeSecrets) { $extra = "etc/smartboss/smartboss.env" }

# tar exit code 1 = a file changed while being read (normal on a live server)
$remote = 'set -e; bash /opt/smartboss/deploy/backup.sh >&2; d=$(ls -t /var/backups/smartboss/smartboss-*.dump | head -1); r=$(echo $d | sed s/dump$/roles.sql/); rc=0; tar -czf - -C / ${d#/} ${r#/} var/lib/docker/volumes/smartboss_miniodata/_data ' + $extra + ' || rc=$?; [ $rc -le 1 ]'

Write-Host "Copying from $Server (you may be asked for the server password)..."
# cmd keeps the binary stream intact; PowerShell 5.1 redirection would corrupt it
# The server reports progress on stderr. When output is redirected to a log, PowerShell 5.1
# turns each such line into an error, so "Stop" would abort here. Exit codes are checked instead.
$ErrorActionPreference = "Continue"
cmd /c "ssh $identity $Server `"$remote`" > `"$file.part`""
if ($LASTEXITCODE -ne 0) { Remove-Item "$file.part" -ErrorAction SilentlyContinue; Write-Host "FAILED: nothing was saved."; exit 1 }

Write-Host "Checking the archive..."
$list = & "$env:SystemRoot\System32\tar.exe" -tzf "$file.part"
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: archive is damaged: $file.part"; exit 1 }
$ErrorActionPreference = "Stop"
$dump = @($list | Where-Object { $_ -like "*.dump" }).Count
$objects = @($list | Where-Object { $_ -like "*miniodata/_data/smartboss/*" }).Count
if ($dump -lt 1) { throw "No database dump inside: $file.part" }
Move-Item -Force "$file.part" $file

$mb = [math]::Round((Get-Item $file).Length / 1MB, 1)
Write-Host "OK: $file ($mb MB), database dump: $dump, stored file entries: $objects"
if ($KeepDays -gt 0) {
  Get-ChildItem $OutDir -Filter "smartboss-*.tar.gz" |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    ForEach-Object { Remove-Item $_.FullName; Write-Host "Removed old copy: $($_.Name)" }
}
Write-Host "This file holds staff and salary data. Keep it on an encrypted disk (BitLocker)."
