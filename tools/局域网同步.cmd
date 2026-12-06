@echo off
rem ASCII only in this file (see docs/更新与发布.md 6.3).
rem Starts the LAN sync server: serves the app + /api/data on port 8899.
chcp 65001 >nul 2>&1
title Dongmo LAN Sync
set "NODE=C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0lan-server.js" "%~dp0..\运行" 8899
echo.
echo Server stopped.
pause
