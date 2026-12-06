@echo off
rem ASCII only. Starts the LAN sync server (app + /api/data) on port 8899.
rem The server defaults to ..\?? and port 8899, so no Chinese path is needed here.
chcp 65001 >nul 2>&1
title Dongmo LAN Sync
set "NODE=C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE%" set "NODE=node"
echo.
echo Starting Dongmo LAN sync server...
"%NODE%" "%~dp0lan-server.js"
echo.
echo Server stopped.
pause