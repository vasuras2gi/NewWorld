@echo off
cd /d "%~dp0openworld-gta\client"
node node_modules\vite\bin\vite.js --host 127.0.0.1 --open /moves.html
if errorlevel 1 pause
