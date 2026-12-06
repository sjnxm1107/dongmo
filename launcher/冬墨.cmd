@echo off
rem ASCII only in this file: changing the code page inside a .cmd makes cmd
rem re-read the rest of the file with the wrong encoding. Chinese lives in
rem tools\update.ps1 (UTF-8 with BOM) instead.
chcp 65001 >nul 2>&1
title Dongmo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update.ps1"
