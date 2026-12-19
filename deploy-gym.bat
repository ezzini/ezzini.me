@echo off
REM Deploy the gym app directly with Wrangler (only needed if gym.ezzini.me is not connected to GitHub in Cloudflare).
cd /d "%~dp0gym"
call npx wrangler deploy
echo.
pause
