param([switch]$Online)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$workspace = Split-Path -Parent $root
$androidDir = Join-Path $root 'android'

$localJdk = Join-Path $workspace 'jdk17\jdk-17.0.2'
if (-not $env:JAVA_HOME -and (Test-Path (Join-Path $localJdk 'bin\java.exe'))) {
    $env:JAVA_HOME = $localJdk
}
$localSdk = Join-Path $workspace 'android-sdk'
if (-not $env:ANDROID_HOME -and (Test-Path (Join-Path $localSdk 'platforms\android-35'))) {
    $env:ANDROID_HOME = $localSdk
    $env:ANDROID_SDK_ROOT = $localSdk
}
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
    throw 'JAVA_HOME 17 is required. Set JAVA_HOME or install the JDK at ..\..\jdk17\jdk-17.0.2.'
}
if (-not $env:ANDROID_HOME -or -not (Test-Path (Join-Path $env:ANDROID_HOME 'platforms\android-35'))) {
    throw 'ANDROID_HOME with platform android-35 is required. Set ANDROID_HOME or install the SDK at ..\..\android-sdk.'
}
if (-not (Test-Path (Join-Path $androidDir 'keystore.properties'))) {
    throw 'android\keystore.properties is missing. Copy keystore.properties.example, generate a JKS with keytool, and fill in the passwords before building.'
}

$tmp = Join-Path $root '.tmp'
$androidHome = Join-Path $root '.android-home'
New-Item -ItemType Directory -Force -Path $tmp, $androidHome | Out-Null
$env:TEMP = $tmp
$env:TMP = $tmp
$env:GRADLE_OPTS = "-Djava.io.tmpdir=$tmp"
$env:ANDROID_USER_HOME = $androidHome
$env:Path = (Join-Path $env:JAVA_HOME 'bin') + ';' + $env:Path

$cachedGradleHome = Join-Path $workspace '.android-build\gradle-home'
$offline = $false
if (-not $env:GRADLE_USER_HOME -and (Test-Path $cachedGradleHome)) {
    $env:GRADLE_USER_HOME = $cachedGradleHome
    $offline = $true
}
$cachedGradle = Join-Path $workspace '.android-build\gradle-8.9\bin\gradle.bat'
$gradle = if (Test-Path $cachedGradle) { $cachedGradle } else { Join-Path $androidDir 'gradlew.bat' }

Push-Location $androidDir
try {
    $gradleArgs = @('--no-daemon', 'assembleRelease')
    if ($offline -and -not $Online) { $gradleArgs = @('--offline') + $gradleArgs }
    & $gradle @gradleArgs
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$source = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$destination = Join-Path $dist 'DSH-Pocket-Android-1.2.12.apk'
Copy-Item -LiteralPath $source -Destination $destination -Force
$file = Get-Item -LiteralPath $destination
$hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
Write-Host "APK: $($file.FullName)"
Write-Host "Size: $($file.Length) bytes"
Write-Host "SHA256: $hash"
