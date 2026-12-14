@echo off
setlocal
cd /d "%~dp0"
set "LOG=%CD%\build-windows.log"
>"%LOG%" echo ANIKAI Windows build %DATE% %TIME%
set "STAGE=Node.js or npm missing. Install Node.js 24 LTS from https://nodejs.org/"
where node >>"%LOG%" 2>&1 || goto failed
where npm >>"%LOG%" 2>&1 || goto failed
node -v >>"%LOG%" 2>&1 || goto failed
call npm -v >>"%LOG%" 2>&1 || goto failed
node -e "if(Math.max(22,Number(process.versions.node.split('.')[0]))!==Number(process.versions.node.split('.')[0]))process.exit(1)" >>"%LOG%" 2>&1 || goto failed
set "STAGE=Dependencies"
echo [1/4] Installing dependencies. Details: build-windows.log
if exist package-lock.json (call npm ci --no-audit --no-fund >>"%LOG%" 2>&1) else (call npm install --no-audit --no-fund >>"%LOG%" 2>&1)
if errorlevel 1 goto failed
set "STAGE=Tests"
echo [2/4] Running tests...
call npm test >>"%LOG%" 2>&1 || goto failed
set "STAGE=Windows packaging"
for /f "usebackq delims=" %%V in (`node -p "require('./package.json').version"`) do set "VERSION=%%V"
if not defined VERSION goto failed
echo [3/4] Building EXE files...
call npm run rooms:prepare >>"%LOG%" 2>&1 || goto failed
call npm run dist:win -- --publish never >>"%LOG%" 2>&1 || goto failed
if not exist "release\ANIKAI-Portable-%VERSION%.exe" goto failed
if not exist "release\ANIKAI-Setup-%VERSION%.exe" goto failed
set "STAGE=Packaged smoke test"
echo [4/4] Checking packaged application...
node scripts\smoke-win.cjs >>"%LOG%" 2>&1 || goto failed
>>"%LOG%" echo SUCCESS
echo Build complete. See release folder.
if not defined ANIKAI_NONINTERACTIVE (
 start "" "%CD%\release"
 pause
)
exit /b 0
:failed
>>"%LOG%" echo FAILED: %STAGE%
echo Build failed: %STAGE%
echo Open build-windows.log for details.
if not defined ANIKAI_NONINTERACTIVE (
 start "" notepad.exe "%LOG%"
 pause
)
exit /b 1
