@echo off
title StudyTrack Local Server
cd /d "%~dp0"

echo ========================================
echo   StudyTrack - Local Dev Server
echo ========================================
echo.

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Applying local D1 migrations...
call npm run db:migrate:local
if errorlevel 1 (
  echo.
  echo [ERROR] Local D1 migration failed.
  pause
  exit /b 1
)

echo.
echo Starting local server on http://localhost:5173 ...
echo Press Ctrl+C to stop.
echo.
call npm run dev -- --open

echo.
pause
