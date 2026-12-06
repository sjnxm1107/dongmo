@echo off
rem ASCII only. Double-click to build the Android APK.
chcp 65001 >nul 2>&1
title Dongmo APK Build
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-apk.ps1"
echo.
echo Done. See build\apk\
pause
