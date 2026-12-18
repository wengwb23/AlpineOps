@echo off
setlocal
cd /d "%~dp0"
if not exist "app\desktop.py" (
  echo Please extract the ENTIRE ZIP to a normal folder first.
  pause
  exit /b 1
)
where py >nul 2>nul
if not errorlevel 1 (
  py -3 app\desktop.py --browser --data-dir "%~dp0data-studio"
) else (
  python app\desktop.py --browser --data-dir "%~dp0data-studio"
)
if errorlevel 1 (
  echo Startup failed. Please keep this window and report the error above.
  pause
)
