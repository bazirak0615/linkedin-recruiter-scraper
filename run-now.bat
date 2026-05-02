@echo off
cd /d "%~dp0"
title LinkedIn Job Scraper

echo.
echo ========================================
echo   LinkedIn Job Scraper
echo ========================================
echo.
echo   Progress will be shown below.
echo   (An Edge window will open automatically - this is normal.)
echo.
echo ----------------------------------------

node auto.js

echo ----------------------------------------
echo.
echo   Done. Results saved to Google Sheets.
echo   (Local backup: auto-results.json)
echo.
echo   Press any key to close this window.
pause >nul
