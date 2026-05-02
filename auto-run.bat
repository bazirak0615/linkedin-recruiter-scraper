@echo off
chcp 65001 >nul
cd /d "%~dp0"
node auto.js >> auto-log.txt 2>&1
