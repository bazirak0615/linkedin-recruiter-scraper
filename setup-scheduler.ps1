$taskName = "LinkedInJobCollector"
$batPath = Join-Path $PSScriptRoot "auto-run.bat"
$workDir = $PSScriptRoot

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

$action = New-ScheduledTaskAction -Execute $batPath -WorkingDirectory $workDir

$trigger1 = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At 11:00AM

$trigger2 = New-ScheduledTaskTrigger -AtLogon

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew

$task = Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger1,$trigger2 -Settings $settings -Force

$task.Triggers[1].Delay = "PT30M"
$task | Set-ScheduledTask

Write-Host "OK - Task registered successfully" -ForegroundColor Green
Read-Host "Press Enter to close"
