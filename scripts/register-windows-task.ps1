[CmdletBinding(SupportsShouldProcess)]
param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path $ProjectRoot).Path
$server = Join-Path $project 'server.js'
if (!(Test-Path $server)) { throw 'Falta server.js en la carpeta indicada.' }
$node = (Get-Command node.exe -ErrorAction Stop).Source
$taskName = 'Servicio Ghost - mapa'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { throw 'Ya existe la tarea. Revisa su configuracion.' }
$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $server + '"') -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -AtLogOn -User ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
$settings = New-ScheduledTaskSettingsSet -RestartCount 8 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
if ($PSCmdlet.ShouldProcess($taskName,'Registrar el inicio de sesion y la recuperacion del servidor')) {
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings | Out-Null
}
