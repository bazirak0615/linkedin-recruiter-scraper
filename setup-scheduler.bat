@echo off
chcp 65001 >nul
echo === LinkedIn 자동 수집 작업 스케줄러 등록 ===
echo.

:: 기존 작업 삭제 (있으면)
schtasks /delete /tn "LinkedIn 채용공고 자동수집" /f >nul 2>&1

:: XML로 작업 생성 (평일 11시 + 로그온 30분 후)
(
echo ^<?xml version="1.0" encoding="UTF-16"?^>
echo ^<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"^>
echo   ^<Triggers^>
echo     ^<CalendarTrigger^>
echo       ^<StartBoundary^>2026-03-06T11:00:00^</StartBoundary^>
echo       ^<Enabled^>true^</Enabled^>
echo       ^<ScheduleByWeek^>
echo         ^<DaysOfWeek^>
echo           ^<Monday /^>
echo           ^<Tuesday /^>
echo           ^<Wednesday /^>
echo           ^<Thursday /^>
echo           ^<Friday /^>
echo         ^</DaysOfWeek^>
echo         ^<WeeksInterval^>1^</WeeksInterval^>
echo       ^</ScheduleByWeek^>
echo     ^</CalendarTrigger^>
echo     ^<LogonTrigger^>
echo       ^<Enabled^>true^</Enabled^>
echo       ^<Delay^>PT30M^</Delay^>
echo     ^</LogonTrigger^>
echo   ^</Triggers^>
echo   ^<Principals^>
echo     ^<Principal^>
echo       ^<LogonType^>InteractiveToken^</LogonType^>
echo       ^<RunLevel^>LeastPrivilege^</RunLevel^>
echo     ^</Principal^>
echo   ^</Principals^>
echo   ^<Settings^>
echo     ^<MultipleInstancesPolicy^>IgnoreNew^</MultipleInstancesPolicy^>
echo     ^<DisallowStartIfOnBatteries^>false^</DisallowStartIfOnBatteries^>
echo     ^<StopIfGoingOnBatteries^>false^</StopIfGoingOnBatteries^>
echo     ^<StartWhenAvailable^>true^</StartWhenAvailable^>
echo     ^<ExecutionTimeLimit^>PT1H^</ExecutionTimeLimit^>
echo     ^<Enabled^>true^</Enabled^>
echo   ^</Settings^>
echo   ^<Actions^>
echo     ^<Exec^>
echo       ^<Command^>"%~dp0\auto-run.bat"^</Command^>
echo       ^<WorkingDirectory^>%~dp0^</WorkingDirectory^>
echo     ^</Exec^>
echo   ^</Actions^>
echo ^</Task^>
) > "%TEMP%\linkedin-task.xml"

schtasks /create /tn "LinkedIn 채용공고 자동수집" /xml "%TEMP%\linkedin-task.xml" /f

if %errorlevel% equ 0 (
    echo.
    echo 등록 완료!
    echo   - 평일 오전 11시에 자동 실행
    echo   - PC가 꺼져있다가 켜지면 로그인 30분 후 자동 실행
    echo   - 11시를 놓친 경우에도 PC 켜지면 실행됨
    echo.
    echo 확인: schtasks /query /tn "LinkedIn 채용공고 자동수집" /v
    echo 삭제: schtasks /delete /tn "LinkedIn 채용공고 자동수집" /f
) else (
    echo.
    echo 등록 실패. 관리자 권한으로 실행해주세요.
)

del "%TEMP%\linkedin-task.xml" >nul 2>&1
echo.
pause
