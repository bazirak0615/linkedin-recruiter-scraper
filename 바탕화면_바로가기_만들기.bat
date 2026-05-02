@echo off
title Create Desktop Shortcut

echo.
echo ========================================
echo   Create Desktop Shortcut
echo ========================================
echo.
echo   Creating "LinkedIn Scraper" shortcut on your Desktop...
echo.

set "TARGET=%~dp0run-now.bat"
set "WORKDIR=%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $shortcutPath = Join-Path $desktop 'LinkedIn Scraper.lnk'; $sc = $ws.CreateShortcut($shortcutPath); $sc.TargetPath = $env:TARGET; $sc.WorkingDirectory = $env:WORKDIR; $sc.IconLocation = 'C:\Windows\System32\SHELL32.dll,14'; $sc.Description = 'LinkedIn Job Scraper - one click run'; $sc.Save(); Write-Host ''; Write-Host ('Created: ' + $shortcutPath) -ForegroundColor Green"

echo.
echo ----------------------------------------
echo   Double-click the desktop icon to start scraping.
echo.
pause
