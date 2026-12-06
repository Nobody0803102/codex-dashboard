$ErrorActionPreference = 'Stop'

try {
    Write-Host 'Codex Dashboard setup'
    Write-Host 'Keep this extracted folder in a permanent location before installing.'
    Write-Host ''

    $manager = Join-Path $PSScriptRoot 'manage.ps1'
    $manifest = Join-Path $PSScriptRoot 'plugins\codex-dashboard\.codex-plugin\plugin.json'
    if (-not (Test-Path -LiteralPath $manager) -or -not (Test-Path -LiteralPath $manifest)) {
        throw 'Extract the complete ZIP, then run install.cmd from the extracted folder.'
    }

    $codex = Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $codex) {
        $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue |
            Sort-Object { [version]$_.Version } -Descending | Select-Object -First 1
        if ($package.InstallLocation) {
            $candidate = Join-Path $package.InstallLocation 'app\resources\codex.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                $env:PATH = (Split-Path -Parent $candidate) + ';' + $env:PATH
                $codex = Get-Command codex.exe -CommandType Application -ErrorAction Stop |
                    Select-Object -First 1
            }
        }
    }
    if (-not $codex) {
        throw 'Install and open Codex Desktop once, then run this installer again.'
    }

    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty Source
    if (-not $node -or ([version](& $node -p 'process.versions.node')).Major -lt 22) {
        $runtime = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin\engine\runtime'
        $node = Get-ChildItem -LiteralPath $runtime -Filter node.exe -File -Recurse -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty FullName
        if (-not $node -or ([version](& $node -p 'process.versions.node')).Major -lt 22) {
            throw 'Install Node.js 22 or newer from https://nodejs.org/ or install Codex Dream Skin first.'
        }
    }

    $answer = [string](Read-Host 'Enable automatic startup at Windows sign-in? [Y/N, default N]')
    $autoStart = $answer.Trim() -match '^(?i:y|yes)$'

    & $manager Install
    if ($autoStart) {
        try {
            & $manager EnableAutoStart
        } catch {
            Write-Warning ('Automatic startup could not be enabled. ' + $_.Exception.Message)
            Write-Host 'You can retry with: powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 EnableAutoStart'
        }
    }

    & $manager Open
    Write-Host ''
    Write-Host 'Setup complete. The full dashboard is open in your browser.'
    Write-Host 'For the inline metrics, open Codex using Codex Dream Skin.'
    Write-Host 'See README.md for startup, status, update and uninstall instructions.'
} catch {
    Write-Host ''
    Write-Host ('Setup failed: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
