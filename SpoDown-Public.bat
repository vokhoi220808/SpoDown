@echo off
title SpoDown Studio Pro (Public Mode)
cd /d "%~dp0"
set PUBLIC_MODE=true
set AUTO_CLEANUP_HOURS=12
echo Starting SpoDown in PUBLIC MODE (Admin OS actions locked, rate-limit active, 12h auto-cleanup)...
node server/index.js
pause
