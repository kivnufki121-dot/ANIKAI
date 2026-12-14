$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
node scripts/smoke-win.cjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
