# 装 Android SDK（命令行工具 + platform 34 + build-tools 34）
# 用法：powershell -File tools\setup-android-sdk.ps1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$base = 'D:\5_程序\5.3_开发环境\android-sdk'
$zipUrl = 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'
$zip = Join-Path $base 'cmdline-tools.zip'

New-Item -ItemType Directory -Force -Path $base | Out-Null

$javaCmd = (Get-Command java.exe -ErrorAction SilentlyContinue)
if ($javaCmd) {
  $env:JAVA_HOME = Split-Path -Parent (Split-Path -Parent $javaCmd.Source)
  Write-Host "JAVA_HOME = $env:JAVA_HOME"
}

if (-not (Test-Path $zip)) {
  Write-Host '下载 cmdline-tools（约 147MB）…'
  Invoke-WebRequest $zipUrl -OutFile $zip -TimeoutSec 3600
}
Write-Host ('下载完成：' + [Math]::Round((Get-Item $zip).Length / 1MB, 1) + ' MB')

$tmp = Join-Path $base '_tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip -DestinationPath $tmp -Force

$ct = Join-Path $base 'cmdline-tools'
New-Item -ItemType Directory -Force -Path $ct | Out-Null
if (Test-Path (Join-Path $ct 'latest')) { Remove-Item (Join-Path $ct 'latest') -Recurse -Force }
Move-Item (Join-Path $tmp 'cmdline-tools') (Join-Path $ct 'latest')
Remove-Item $tmp -Recurse -Force

$sdkmgr = Join-Path $ct 'latest\bin\sdkmanager.bat'
if (-not (Test-Path $sdkmgr)) { throw 'sdkmanager 没解出来' }

Write-Host '接受许可…'
$y = 1..40 | ForEach-Object { 'y' }
$y | & $sdkmgr --sdk_root=$base --licenses 2>&1 | Select-Object -Last 5

Write-Host '安装 platform-tools / platforms;android-34 / build-tools;34.0.0 …'
& $sdkmgr --sdk_root=$base 'platform-tools' 'platforms;android-34' 'build-tools;34.0.0' 2>&1 | Select-Object -Last 10

Write-Host ''
Write-Host '装好了：'
Get-ChildItem $base -Directory | ForEach-Object { '  ' + $_.Name }
Write-Host ('android.jar: ' + (Test-Path (Join-Path $base 'platforms\android-34\android.jar')))
Write-Host ('apksigner:  ' + (Test-Path (Join-Path $base 'build-tools\34.0.0\apksigner.bat')))
