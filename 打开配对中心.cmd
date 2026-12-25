@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\open-pairing.ps1"
if errorlevel 1 pause
