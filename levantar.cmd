@echo off
REM Doble click: levanta VentaGamer con Docker Desktop (ver LEEME-PROFESOR.md).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0levantar.ps1" %*
pause
