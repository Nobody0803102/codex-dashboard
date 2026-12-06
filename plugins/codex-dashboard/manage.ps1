param(
    [ValidateSet('Open', 'Start', 'Status', 'Stop', 'Watch', 'Refresh')]
    [string]$Action = 'Open',
    [switch]$PanelOnly,
    [switch]$ForRestart,
    [string]$ExpectedVersion
)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'Refresh') {
    $manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '.codex-plugin\plugin.json') | ConvertFrom-Json
    if (-not $ExpectedVersion -or $manifest.version -ne $ExpectedVersion) {
        throw 'The local Dashboard version changed before it could be refreshed.'
    }
    $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue |
        Sort-Object { [version]$_.Version } -Descending | Select-Object -First 1
    $codexCli = if ($package.InstallLocation) { Join-Path $package.InstallLocation 'app\resources\codex.exe' }
    if (-not $codexCli -or -not (Test-Path -LiteralPath $codexCli -PathType Leaf)) {
        $codexCli = (Get-Command codex.exe -CommandType Application -ErrorAction Stop |
            Select-Object -First 1).Source
    }
    $pluginId = 'codex-dashboard@local-codex-dashboard'
    $catalog = & $codexCli plugin list --marketplace local-codex-dashboard --json
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the installed Dashboard.' }
    $installed = (($catalog -join [Environment]::NewLine) | ConvertFrom-Json).installed |
        Where-Object pluginId -EQ $pluginId | Select-Object -First 1
    if (-not $installed.installed) { 'uninstalled'; return }
    if (-not $installed.enabled) { 'disabled'; return }
    if ($installed.source.source -ne 'local' -or
        [IO.Path]::GetFullPath($installed.source.path) -ine [IO.Path]::GetFullPath($PSScriptRoot)) {
        'different-source'
        return
    }
    if ([version]$installed.version -gt [version]$ExpectedVersion) { 'source-older'; return }
    & $codexCli plugin add $pluginId | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not refresh the local Dashboard plugin.' }
    'refreshed'
    return
}

function Find-DreamSkinNode {
    $runtimeFolder = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin\engine\runtime'
    Get-ChildItem -LiteralPath $runtimeFolder -Filter node.exe -File -Recurse -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty FullName
}

function Find-DashboardNode {
    if ($Action -eq 'Watch') {
        $dreamSkinNode = Find-DreamSkinNode
        if ($dreamSkinNode) { return $dreamSkinNode }
    }
    $availableNode = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1).Source
    if ($availableNode -and ([int]((& $availableNode -p 'process.versions.node.split(".")[0]') | Select-Object -First 1)) -ge 22) {
        return $availableNode
    }
    $dreamSkinNode = Find-DreamSkinNode
    if ($dreamSkinNode) { return $dreamSkinNode }
    throw 'Codex Dashboard requires Node.js 22 or newer.'
}

$scriptPath = Join-Path $PSScriptRoot 'runtime\server.mjs'
$dataDir = if ($env:CODEX_DASHBOARD_DATA) { $env:CODEX_DASHBOARD_DATA }
    else { Join-Path $env:LOCALAPPDATA 'CodexUsageDashboard' }
$pausePath = Join-Path $dataDir 'dashboard-pause.txt'

function Get-DashboardLogon {
    $account = & (Join-Path $env:SystemRoot 'System32\whoami.exe') /logonid
    if ($LASTEXITCODE -ne 0 -or $account -notmatch '^S-1-5-5-\d+-\d+$') {
        throw 'Could not identify the current Windows logon.'
    }
    $account
}

function Get-Dashboard([string]$Query) {
    $ErrorActionPreference = 'Continue'
    $message = & $node $scriptPath $Query 2>$null
    if ($LASTEXITCODE -eq 0) { $message }
}

if ($Action -eq 'Watch') {
    if ((Test-Path -LiteralPath $pausePath) -and
        ([string](Get-Content -Raw -LiteralPath $pausePath)).Trim() -eq (Get-DashboardLogon)) { return }
    do {
        $node = Find-DashboardNode
        if (Get-Dashboard status) { return }
        & $node $scriptPath serve --wait-for-codex --follow-updates
        $dashboardExit = $LASTEXITCODE
    } while ($dashboardExit -eq 75)
    if ($dashboardExit -ne 0) { throw 'Codex Dashboard automatic service exited unexpectedly.' }
    return
}

$node = Find-DashboardNode
if ($Action -eq 'Status') {
    $status = Get-Dashboard status
    if ($status) { $status } else { 'Codex Dashboard is stopped.' }
    return
}
if ($Action -eq 'Stop') {
    if ($ForRestart) {
        if (Test-Path -LiteralPath $pausePath) { Remove-Item -LiteralPath $pausePath }
    } else {
        $logon = Get-DashboardLogon
        [void][IO.Directory]::CreateDirectory($dataDir)
        Set-Content -LiteralPath $pausePath -Value $logon -Encoding Ascii
    }
    if (Get-Dashboard status) {
        $null = Get-Dashboard stop
        for ($i = 0; $i -lt 28 -and (Get-Dashboard status); $i++) {
            Start-Sleep -Milliseconds 250
        }
        if (Get-Dashboard status) { throw 'Dashboard is still stopping.' }
    }
    'Codex Dashboard is stopped.'
    return
}

$url = Get-Dashboard url
if (-not $url) {
    $arguments = @('"' + $scriptPath + '"', 'serve')
    if ($PanelOnly) { $arguments += '--panel-only' }
    $process = Start-Process -FilePath $node -ArgumentList $arguments -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 24 -and -not $url; $i++) {
        Start-Sleep -Milliseconds 300
        $url = Get-Dashboard url
        if ($process.HasExited -and -not $url) { break }
    }
}
if (-not $url) { throw 'Codex Dashboard could not start. Check that local port 46128 is free.' }
if ($Action -eq 'Open') { Start-Process $url }
'Codex Dashboard is running.'
