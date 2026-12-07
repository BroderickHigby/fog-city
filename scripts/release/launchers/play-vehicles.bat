@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto find_python
set "python=py -3"
goto setup

:find_python
where python >nul 2>nul
if errorlevel 1 (
  echo Install Python 3 from python.org, then open this launcher again.
  pause
  exit /b 1
)
set "python=python"

:setup
if /i "%~1"=="--dry-run" (
  %python% scripts\setup-assets.py --vehicle-playtest --dry-run
  if errorlevel 1 exit /b 1
  exit /b 0
)
%python% scripts\setup-assets.py --vehicle-playtest
if errorlevel 1 (
  echo Vehicle asset setup stopped. Check that Python 3 is installed and run this launcher again to resume.
  pause
  exit /b 1
)
if /i "%~1"=="--install-only" exit /b 0
set "spawn=--ride-bicycle"
for %%A in (%*) do if /i "%%~A"=="--drive-boat" set "spawn="
call play.bat --vehicle-entry --vehicle-occupants --npc-life %spawn% %*
exit /b %errorlevel%
