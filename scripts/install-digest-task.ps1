$ErrorActionPreference = 'Stop'
$projectDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$nodeExecutable = (Get-Command node -ErrorAction Stop).Source
$tsxEntry = Join-Path $projectDirectory 'node_modules\tsx\dist\cli.mjs'
$workerEntry = Join-Path $projectDirectory 'scripts\digest-worker.ts'
if (!(Test-Path -LiteralPath $tsxEntry)) { throw 'Run npm install in the project first.' }
$taskName = 'ERP-Daily-Activity-Mail'
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) { throw "Task $taskName already exists. Update it in Task Scheduler instead of creating a duplicate." }
$action = New-ScheduledTaskAction -Execute $nodeExecutable -Argument "`"$tsxEntry`" `"$workerEntry`"" -WorkingDirectory $projectDirectory
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'ERP Gmail activity digest worker; company schedules are managed inside the ERP.' | Out-Null
Write-Output 'Task registered. Starts at your next Windows sign-in. To start now, use Task Scheduler > Run. For running while signed out, configure Run whether user is logged on or not in Task Scheduler using your Windows credentials.'
