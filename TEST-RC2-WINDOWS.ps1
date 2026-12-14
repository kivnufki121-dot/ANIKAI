param([string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'ANIKAI-Direct\6.0.0-rc.2'))
$ErrorActionPreference='Stop'
$exe=Join-Path $InstallDir 'runtime\electron.exe'
$app=Join-Path $InstallDir 'app'
if(!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath (Join-Path $app 'package.json'))){throw 'Installation not found. Pass -InstallDir for a patched installation.'}
$pkg=Get-Content -LiteralPath (Join-Path $app 'package.json') -Raw | ConvertFrom-Json
if($pkg.version -ne '6.0.0-rc.2'){throw 'Expected ANIKAI 6.0 RC2.'}
$report=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('ANIKAI-RC1-smoke-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.json')
$env:ANIKAI_SMOKE_REPORT=$report
try {
 $p=Start-Process -FilePath $exe -ArgumentList @(('"'+$app+'"'),'--smoke-test') -PassThru
 if(-not $p.WaitForExit(90000)){$p.Kill();throw 'Smoke test timeout'}
 if(!(Test-Path -LiteralPath $report)){throw 'Missing smoke report'}
 $r=Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
 Write-Host ('Report: '+$report)
 $r | ConvertTo-Json -Depth 6
 if($p.ExitCode -ne 0 -or !$r.ok -or !$r.ui -or !$r.storage -or !$r.decoded -or $r.time -le 0.3 -or !$r.localHlsDecoded -or $r.localHlsLevels -lt 2){throw 'Required UI, SQLite, WebM or HLS check failed'}
 if(!$r.dashDecoded){Write-Warning 'DASH not verified; test separately'}
 Write-Host 'PASS: local UI, SQLite, WebM and HLS. Online playback and Windows integration require manual checks.'
} finally {Remove-Item Env:ANIKAI_SMOKE_REPORT -ErrorAction SilentlyContinue}
