@echo off
setlocal
cd /d "%~dp0bootstrap"
node ..\scripts\prepare-rooms.cjs || exit /b 1
node ..\scripts\build-static.cjs || exit /b 1
go generate . || exit /b 1
set GOOS=windows
set GOARCH=amd64
set CGO_ENABLED=0
go build -trimpath -ldflags "-s -w -H windowsgui -X main.guiBuild=yes -X main.offlineOnly=yes" -o offline-template.exe .
if errorlevel 1 exit /b 1
go build -tags offlinebuilder -trimpath -ldflags "-s -w -X main.defaultMode=make-offline" -o "..\ANIKAI-8.1-Build-Offline-Setup.exe" .
if errorlevel 1 exit /b 1
echo Builder compiled. The builder, not the setup template, creates the complete offline installer.
