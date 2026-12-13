@echo off
rem Double-click to start 2nd Renaissance in its own window. Needs Node.js 20 or newer (https://nodejs.org).
rem Closing the 2nd Renaissance window stops the app.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again. & pause & exit /b 1)
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath node -ArgumentList 'server.js','--window' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
