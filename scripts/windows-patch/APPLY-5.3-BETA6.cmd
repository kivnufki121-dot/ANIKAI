@echo off
setlocal
set "BASE=%LOCALAPPDATA%\ANIKAI-Direct"
set "ROOT="
set "MULTIPLE="
for /D %%D in ("%BASE%\*") do if exist "%%~fD\.ready" if exist "%%~fD\runtime\electron.exe" if exist "%%~fD\app\package.json" (
 findstr /L /C:"5.3.0-beta.5" "%%~fD\app\package.json" >nul && (
  if defined ROOT set "MULTIPLE=1"
  set "ROOT=%%~fD"
 )
)
if not "%~1"=="" (
 set "ROOT=%~f1"
 set "MULTIPLE="
)
if defined MULTIPLE goto multi
if not defined ROOT goto missing
if not exist "%ROOT%\.ready" goto missing
if not exist "%ROOT%\runtime\electron.exe" goto missing
findstr /L /C:"5.3.0-beta.5" "%ROOT%\app\package.json" >nul || goto missing
set "APP=%ROOT%\app"
set "BACK=%ROOT%\beta5-before-5.3-beta6"
set "FILES=dist\controller.js dist\index.html dist\media-tools.mjs package.json electron\store.cjs electron\main.cjs electron\preload.cjs"
if exist "%BACK%" goto exists
for %%F in (%FILES%) do if not exist "%APP%\%%F" goto missing
for %%F in (%FILES%) do if not exist "%~dp0files\%%F" goto missing
if not exist "%APP%\dist\hls.min.js" goto missing
echo Target: %ROOT%
echo Close ANIKAI before applying the patch. Library and Electron runtime are not modified.
choice /C YN /M "Update ANIKAI 5.3 Beta 5 to 5.3 Beta 6"
if errorlevel 2 goto end
mkdir "%BACK%\electron" || goto backupfail
mkdir "%BACK%\dist" || goto backupfail
for %%F in (%FILES%) do copy /Y "%APP%\%%F" "%BACK%\%%F" >nul || goto backupfail
for %%F in (%FILES%) do copy /Y "%~dp0files\%%F" "%APP%\%%F" >nul || goto rollback
findstr /L /C:"5.3.0-beta.6" "%APP%\package.json" >nul || goto rollback
echo Updated. Open your usual ANIKAI EXE.
echo Backup: %BACK%
goto end
:rollback
echo Patch failed; restoring previous files.
for %%F in (%FILES%) do copy /Y "%BACK%\%%F" "%APP%\%%F" >nul || goto restorefail
echo Restored previous files. Original backup retained.
goto end
:restorefail
echo Restore incomplete. Do not start ANIKAI. Backup preserved.
goto end
:backupfail
echo Backup failed; app files were not changed.
goto end
:exists
echo Backup already exists; no files changed.
goto end
:multi
echo Several Beta 5 installations found. Specify the exact installation folder as the first argument.
goto end
:missing
echo Beta 5 or required files not found. Extract entire archive. No files changed.
:end
pause
