param(
    [ValidateSet('Open', 'Start', 'Status', 'Stop', 'Install', 'Uninstall', 'EnableAutoStart', 'DisableAutoStart')]
    [string]$Action = 'Open',
    [switch]$PanelOnly
)
$ErrorActionPreference = 'Stop'
$runtime = Join-Path $PSScriptRoot 'plugins\codex-dashboard\manage.ps1'
$taskName = 'Codex Dashboard - ' + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ($Action -in @('Install', 'Uninstall')) {
    $codexCommand = Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    $codexCli = $codexCommand.Source
    if (-not $codexCli) {
        $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue |
            Sort-Object { [version]$_.Version } -Descending | Select-Object -First 1
        if ($package.InstallLocation) {
            $candidate = Join-Path $package.InstallLocation 'app\resources\codex.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $codexCli = $candidate }
        }
    }
    if (-not $codexCli) { throw 'Install and open Codex Desktop before managing the plugin.' }
}

function Remove-DashboardStartupTask {
    $task = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
    if (-not $task) { return }
    Disable-ScheduledTask -TaskName $taskName -TaskPath '\' | Out-Null
    if ($task.State -eq 'Running') { & $runtime Stop -ForRestart }
    Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false
}

if ($Action -eq 'Install') {
    & $codexCli plugin marketplace add $PSScriptRoot
    if ($LASTEXITCODE -ne 0) { throw 'Could not register the local marketplace.' }
    & $codexCli plugin add 'codex-dashboard@local-codex-dashboard'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the Codex plugin.' }
} elseif ($Action -eq 'Uninstall') {
    Remove-DashboardStartupTask
    & $runtime Stop
    & $codexCli plugin remove 'codex-dashboard@local-codex-dashboard'
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove the Codex plugin.' }
    & $codexCli plugin marketplace remove 'local-codex-dashboard'
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove the local marketplace.' }
} elseif ($Action -eq 'EnableAutoStart') {
    $scriptHost = Join-Path $env:SystemRoot 'System32\wscript.exe'
    $hiddenLauncher = Join-Path (Split-Path -Parent $runtime) 'launch-hidden.vbs'
    $taskArguments = '//B //Nologo "{0}"' -f $hiddenLauncher
    $existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
    $recovery = $existing.Triggers | Where-Object {
        $_.Enabled -and $_.Repetition.Interval -eq 'PT1M' -and -not $_.Repetition.Duration
    }
    $hiddenAction = $existing.Actions | Where-Object {
        $_.Execute -eq $scriptHost -and $_.Arguments -eq $taskArguments
    }
    if ($existing.State -eq 'Running' -and $recovery -and $hiddenAction) {
        'Codex Dashboard automatic startup is enabled.'
        return
    }
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $taskAction = New-ScheduledTaskAction -Execute $scriptHost -Argument $taskArguments
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $recoveryTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    & $runtime Stop -ForRestart
    if ($existing.State -eq 'Running') {
        for ($i = 0; $i -lt 20; $i++) {
            if ((Get-ScheduledTask -TaskName $taskName -TaskPath '\').State -ne 'Running') { break }
            Start-Sleep -Milliseconds 250
        }
        if ((Get-ScheduledTask -TaskName $taskName -TaskPath '\').State -eq 'Running') {
            throw 'Previous Dashboard task is still exiting.'
        }
    }
    $null = Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $taskAction -Trigger @($trigger, $recoveryTrigger) -Principal $principal -Settings $settings -Description 'Starts Codex Dashboard at logon and recovers it after unexpected exits.' -Force
    Start-ScheduledTask -TaskName $taskName -TaskPath '\'
    'Codex Dashboard automatic startup is enabled.'
} elseif ($Action -eq 'DisableAutoStart') {
    Remove-DashboardStartupTask
    'Codex Dashboard automatic startup is disabled.'
} else {
    & $runtime $Action -PanelOnly:$PanelOnly
}
