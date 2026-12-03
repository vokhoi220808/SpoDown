@echo off
title SpoDown Studio Pro
cd /d "%~dp0"
start "" http://localhost:3000
node server/index.js
pause
