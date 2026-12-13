@echo off
rem Double-click to start 2nd Renaissance. Needs Node.js 20 or newer (https://nodejs.org).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again. & pause & exit /b 1)
start "" http://127.0.0.1:8790
node server.js
pause
