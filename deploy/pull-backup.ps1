# Copy a full backup (database + attached files) from the server to this PC.
#   powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1
#   add -IncludeSecrets to also save /etc/smartboss/smartboss.env (passwords and encryption keys;
#   without it encrypted fields such as bank accounts cannot be restored). Keep that file private.
# Needs: ssh access to the server as root. Does not change or delete anything except
# writing a new database dump in /var/backups/smartboss (same as the nightly job).
param(
  [string]$Server = "root@68.183.237.13",
  [string]$OutDir = "D:\SmartBoss-backup",
  [string]$Key = "$env:USERPROFILE\.ssh\smartboss_do",
  [switch]$IncludeSecrets
)
$ErrorActionPreference = "Stop"
$identity = ""
if (Test-Path $Key) { $identity = "-i `"$Key`"" }

New-Item -ItemType Directory -Force $OutDir | Out-Null
$file = Join-Path $OutDir ("smartboss-{0}.tar.gz" -f (Get-Date -Format "yyyyMMdd-HHmm"))
$extra = ""
if ($IncludeSecrets) { $extra = "etc/smartboss/smartboss.env" }

# tar exit code 1 = a file changed while being read (normal on a live server)
$remote = 'set -e; bash /opt/smartboss/deploy/backup.sh >&2; d=$(ls -t /var/backups/smartboss/smartboss-*.dump | head -1); r=$(echo $d | sed s/dump$/roles.sql/); rc=0; tar -czf - -C / ${d#/} ${r#/} var/lib/docker/volumes/smartboss_miniodata/_data ' + $extra + ' || rc=$?; [ $rc -le 1 ]'

Write-Host "Copying from $Server (you may be asked for the server password)..."
# cmd keeps the binary stream intact; PowerShell 5.1 redirection would corrupt it
cmd /c "ssh $identity $Server `"$remote`" > `"$file.part`""
if ($LASTEXITCODE -ne 0) { Remove-Item "$file.part" -ErrorAction SilentlyContinue; throw "Backup failed - nothing was saved." }

Write-Host "Checking the archive..."
$list = & "$env:SystemRoot\System32\tar.exe" -tzf "$file.part"
if ($LASTEXITCODE -ne 0) { throw "Archive is damaged: $file.part" }
$dump = @($list | Where-Object { $_ -like "*.dump" }).Count
$objects = @($list | Where-Object { $_ -like "*miniodata/_data/smartboss/*" }).Count
if ($dump -lt 1) { throw "No database dump inside: $file.part" }
Move-Item -Force "$file.part" $file

$mb = [math]::Round((Get-Item $file).Length / 1MB, 1)
Write-Host "OK: $file ($mb MB), database dump: $dump, stored file entries: $objects"
Write-Host "This file holds staff and salary data. Keep it on an encrypted disk (BitLocker)."
