@echo off
REM Publish everything in this folder to GitHub. Cloudflare then rebuilds ezzini.me (and gym.ezzini.me if connected).
cd /d "%~dp0"
echo.
echo Changes to publish:
git status --short
echo.
git add -A
git commit -m "Update %date% %time:~0,5%"
git push
echo.
if %errorlevel%==0 (echo Done. The site updates in about a minute.) else (echo Something went wrong: copy the text above and send it to Claude.)
echo.
pause
