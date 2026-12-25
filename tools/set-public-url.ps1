param(
    [string]$Url,
    [switch]$Clear
)

$ErrorActionPreference = 'Stop'
$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$stateDir = Join-Path $dshHome 'dsh-pocket'
$file = Join-Path $stateDir 'public-url.txt'

if ($Clear) {
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    Write-Host "Public URL cleared. The pairing page will use LAN addresses only."
    exit 0
}

if (-not $Url -or -not $Url.Trim()) {
    throw 'Usage: powershell -ExecutionPolicy Bypass -File tools\set-public-url.ps1 -Url https://dsh.example.com'
}

$uri = $null
if (-not [Uri]::TryCreate($Url.Trim(), [UriKind]::Absolute, [ref]$uri)) {
    throw "Not a valid absolute URL: $Url"
}
if ($uri.Scheme -ne 'https' -and $uri.Scheme -ne 'http') {
    throw "Only http:// and https:// URLs are supported."
}
if ($uri.UserInfo) {
    throw "Do not put credentials in the public URL."
}
$origin = $uri.GetLeftPart([UriPartial]::Authority) + $uri.AbsolutePath.TrimEnd('/')
if ($uri.Scheme -eq 'http') {
    Write-Warning "The public URL is plain HTTP. Use HTTPS (FRP https2http + a trusted certificate) before using it over the internet."
}

New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
Set-Content -LiteralPath $file -Value $origin -Encoding ASCII -NoNewline
Write-Host "Public URL saved: $origin"
Write-Host "Refresh the pairing page (http://127.0.0.1:47822/pair) and choose the public address."
Write-Host "Use this URL with an FRP https2http proxy; never forward the local admin port 47822."
