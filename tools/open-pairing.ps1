param([switch]$NoOpen)

$ErrorActionPreference = 'Stop'
$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$runtimeFile = Join-Path $dshHome 'dsh-pocket\runtime.json'
$url = 'http://127.0.0.1:47821/pair'

if (Test-Path -LiteralPath $runtimeFile) {
    try {
        $runtime = Get-Content -LiteralPath $runtimeFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($runtime.pairUrl) { $url = [string]$runtime.pairUrl }
    } catch {
        Write-Warning "Could not read runtime.json; using the default port."
    }
}

$healthUrl = $url -replace '/pair$', '/api/health'
try {
    $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
    Write-Host "DSH Pocket bridge is online: $($health.serverName) (DSH $($health.dshVersion))"
} catch {
    Write-Host "DSH Pocket bridge did not answer yet."
    Write-Host "Make sure DSH is running and the DSH Pocket bridge plugin is enabled, then run this again."
}

Write-Host "Pairing center: $url"
if (-not $NoOpen) {
    Start-Process $url
}
