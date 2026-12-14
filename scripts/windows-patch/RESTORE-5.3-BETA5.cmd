@echo off
setlocal
set "BASE=%LOCALAPPDATA%\ANIKAI-Direct"
set "ROOT="
set "MULTIPLE="
for /D %%D in ("%BASE%\*") do if exist "%%~fD\beta5-before-5.3-beta6\package.json" (
 if defined ROOT set "MULTIPLE=1"
 set "ROOT=%%~fD"
)
if not "%~1"=="" (
 set "ROOT=%~f1"
 set "MULTIPLE="
)
if defined MULTIPLE goto multi
if not defined ROOT goto missing
set "APP=%ROOT%\app"
set "BACK=%ROOT%\beta5-before-5.3-beta6"
set "FILES=dist\controller.js dist\index.html dist\media-tools.mjs package.json electron\store.cjs electron\main.cjs electron\preload.cjs"
if not exist "%APP%\package.json" goto missing
findstr /L /C:"5.3.0-beta.6" "%APP%\package.json" >nul || goto missing
findstr /L /C:"5.3.0-beta.5" "%BACK%\package.json" >nul || goto missing
for %%F in (%FILES%) do if not exist "%BACK%\%%F" goto missing
echo Target: %ROOT%
echo Close all ANIKAI windows.
choice /C YN /M "Restore the original 5.3 Beta 5 files"
if errorlevel 2 goto end
for %%F in (%FILES%) do copy /Y "%BACK%\%%F" "%APP%\%%F" >nul || goto failed
move "%BACK%" "%BACK%-restored-%RANDOM%" >nul
echo Restored. Open usual ANIKAI EXE. User data retained.
goto end
:failed
echo Restore incomplete; backup preserved. Retry before launch.
goto end
:multi
echo Several backups found. Specify the exact installation folder as the first argument.
goto end
:missing
echo Complete backup not found. No changes.
:end
pause
