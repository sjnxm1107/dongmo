# 冬墨 · 发版脚本
#
# 做四件事：
#   1. 按 js/settings.js 里的版本号和 docs/CHANGELOG.md 的更新说明，生成版本清单
#   2. 打出两个包：应用包 dongmo-latest.zip、整站包
#   3. 传到 Netlify（站点 dongmo-app），等它发布完，再回读确认
#   4. 把「冬墨-运行」那份本地副本同步到这个版本（含启动器）
#
# 用法：
#   powershell -File tools\publish.ps1              # 全流程
#   powershell -File tools\publish.ps1 -SkipDeploy  # 只打包 + 同步本地副本，不上传
#
param(
  [switch]$SkipDeploy,
  [string]$RuntimeDir = 'D:\5_程序\5.4_自开发软件\冬墨\运行'
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$siteId = '34f6e820-76ef-44d2-9de4-6388111cfd22'
$siteUrl = 'https://dongmo-app.netlify.app'
$build = Join-Path $root 'build'
$appDir = Join-Path $build 'app'
$siteDir = Join-Path $build 'site'
$deployZip = Join-Path $build 'deploy.zip'

function Step($msg) { Write-Host ('  ' + $msg) -ForegroundColor Cyan }
function Fail($msg) { Write-Host ('  ✗ ' + $msg) -ForegroundColor Red; exit 1 }

Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

# PowerShell 5.1 自带的 CreateFromDirectory 会把路径写成反斜杠（assets\body.png），
# Netlify 认不出来就全 404。这里自己压，条目路径一律用正斜杠。
function New-Zip([string]$sourceDir, [string]$zipPath) {
  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
  $base = (Resolve-Path $sourceDir).Path.TrimEnd('\')
  $zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
  try {
    Get-ChildItem $sourceDir -Recurse -File | ForEach-Object {
      $rel = $_.FullName.Substring($base.Length + 1).Replace('\', '/')
      $entry = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
      $out = $entry.Open()
      $in = [System.IO.File]::OpenRead($_.FullName)
      try { $in.CopyTo($out) } finally { $in.Dispose(); $out.Dispose() }
    }
  } finally {
    $zip.Dispose()
  }
}

# ---------- 1. 版本与说明 ----------

$settingsPath = Join-Path $root 'js\settings.js'
$settingsText = Get-Content $settingsPath -Raw -Encoding UTF8
if ($settingsText -notmatch "var VERSION = '([0-9.]+)'") { Fail 'js/settings.js 里找不到 VERSION' }
$version = $Matches[1]
$date = Get-Date -Format 'yyyy-MM-dd'

Write-Host "冬墨 v$version · $date"

$notes = @()
$clPath = Join-Path $root 'docs\CHANGELOG.md'
if (Test-Path $clPath) {
  $cl = Get-Content $clPath -Raw -Encoding UTF8
  $m = [regex]::Match($cl, '(?m)^##\s*' + [regex]::Escape($version) + '\s*[—\-]')
  if ($m.Success) {
    $rest = $cl.Substring($m.Index)
    $end = $rest.IndexOf("`n---")
    if ($end -lt 0) { $end = $rest.Length }
    $block = $rest.Substring(0, $end)
    $skipSection = $false
    foreach ($line in ($block -split "`r?`n")) {
      # 只收「新增 / 改动 / 修复」里的条目，碰到「说明 / 测试」就不收了
      if ($line -match '^###\s*(.+)$') {
        $skipSection = ($Matches[1] -match '说明|测试|工程')
        continue
      }
      if ($skipSection) { continue }
      if ($line -match '^\s*-\s+(.+)$') {
        $t = $Matches[1].Trim() -replace '\*\*', '' -replace '`', ''
        if ($t.Length -gt 120) { $t = $t.Substring(0, 118) + '…' }
        $notes += $t
      }
    }
  }
}
if ($notes.Count -eq 0) { $notes = @("v$version") }
if ($notes.Count -gt 8) { $notes = $notes[0..7] }

Step ("更新说明 " + $notes.Count + " 条")

# ---------- 2. 打包 ----------

foreach ($d in @($appDir, $siteDir)) {
  if (Test-Path $d) { Remove-Item $d -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $d | Out-Null
}

# 只带站点需要的文件，不碰 docs / tests / 人为修改意见
# 把 $srcDir 里的内容并进 $destDir（同名覆盖）。
# 不能直接用 Copy-Item 拷目录：目标目录已存在时它会塞成 js\js。
function Copy-Into([string]$srcDir, [string]$destDir) {
  if (-not (Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }
  Get-ChildItem $srcDir -Force | ForEach-Object {
    $target = Join-Path $destDir $_.Name
    if ($_.PSIsContainer) {
      if (-not (Test-Path $target)) { New-Item -ItemType Directory -Force -Path $target | Out-Null }
      Copy-Into $_.FullName $target
    } else {
      Copy-Item $_.FullName $target -Force
    }
  }
}

$appItems = @('index.html', 'manifest.webmanifest', 'css', 'js', 'assets')
foreach ($item in $appItems) {
  $src = Join-Path $root $item
  if (-not (Test-Path $src)) { Fail "缺文件：$item" }
  Copy-Item $src (Join-Path $appDir $item) -Recurse -Force
}
Set-Content -Path (Join-Path $appDir 'version.txt') -Value $version -Encoding UTF8 -NoNewline

# 应用包（给启动器下载用）：应用文件在包的根上
$appZip = Join-Path $siteDir 'dongmo-latest.zip'
if (Test-Path $appZip) { Remove-Item $appZip -Force }
New-Zip $appDir $appZip
Step ("应用包 " + [Math]::Round((Get-Item $appZip).Length / 1KB) + " KB")

# 整站：应用 + 版本清单
foreach ($item in $appItems) {
  Copy-Item (Join-Path $appDir $item) (Join-Path $siteDir $item) -Recurse -Force
}
Copy-Item (Join-Path $appDir 'version.txt') (Join-Path $siteDir 'version.txt') -Force

$feed = [ordered]@{
  version  = $version
  date     = $date
  notes    = $notes
  url      = $siteUrl + '/'
  download = $siteUrl + '/dongmo-latest.zip'
  minData  = 1
}
$json = $feed | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText((Join-Path $siteDir 'version.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $siteDir 'version.js'),
  ('DM.remoteVersion = ' + $json + ';' + "`n"), (New-Object System.Text.UTF8Encoding($false)))

$headers = @(
  '/version.json',
  '  Cache-Control: no-store',
  '/version.js',
  '  Cache-Control: no-store',
  '/dongmo-latest.zip',
  '  Cache-Control: no-store'
) -join "`n"
[System.IO.File]::WriteAllText((Join-Path $siteDir '_headers'), $headers + "`n", (New-Object System.Text.UTF8Encoding($false)))

if (Test-Path $deployZip) { Remove-Item $deployZip -Force }
New-Zip $siteDir $deployZip
Step ("整站包 " + [Math]::Round((Get-Item $deployZip).Length / 1KB) + " KB")

# ---------- 3. 上传 ----------

if ($SkipDeploy) {
  Step '跳过上传（-SkipDeploy）'
} else {
  $cfgPath = Join-Path $env:APPDATA 'netlify\Config\config.json'
  if (-not (Test-Path $cfgPath)) { Fail '没找到 Netlify 的登录信息（%APPDATA%\netlify\Config\config.json）' }
  $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
  $token = $null
  foreach ($u in $cfg.users.PSObject.Properties) { if ($u.Value.auth -and $u.Value.auth.token) { $token = $u.Value.auth.token } }
  if (-not $token) { Fail 'Netlify 登录信息里没有 token' }
  $h = @{ Authorization = "Bearer $token" }

  # 必须走 CLI：云同步的函数只有 CLI 的 --functions 能带上，
  # 用 API 直传 zip 会把函数丢掉（旧的部署里没有函数，同步就 404）。
  $nodeExe = 'C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
  $pnpmMjs = 'C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
  if (-not (Test-Path $nodeExe) -or -not (Test-Path $pnpmMjs)) { Fail '找不到本机的 node/pnpm（打包发版要用）' }

  Step '上传到 Netlify（带云同步函数）…'
  $env:PATH = (Split-Path -Parent $nodeExe) + ';' + $env:PATH
  $env:npm_config_registry = 'https://registry.npmmirror.com'
  $env:NETLIFY_AUTH_TOKEN = $token
  $fnDir = Join-Path $root 'netlify\functions'
  $cliArgs = @(
    $pnpmMjs, '--package=netlify-cli@17', 'dlx', 'netlify', 'deploy', '--prod',
    '--dir', $siteDir, '--functions', $fnDir,
    '--site', $siteId, '--message', "v$version"
  )
  & $nodeExe @cliArgs 2>&1 | Select-Object -Last 8 | ForEach-Object { Step $_ }
  # 注意：netlify-cli 成功时也可能返回 1，所以不判退出码，靠下面回读版本确认

  Step '回读线上版本…'
  $ok = $false
  for ($i = 0; $i -lt 10; $i++) {
    try {
      $live = Invoke-RestMethod -Uri "$siteUrl/version.json?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" -TimeoutSec 25
      if ($live.version -eq $version) { $ok = $true; break }
    } catch { }
    Start-Sleep -Seconds 3
  }
  if ($ok) { Step ("线上已是 v$version") } else { Step '线上回读没对上，等下自己刷新看一眼' }
}

# ---------- 4. 同步本地运行副本 ----------

if (-not (Test-Path $RuntimeDir)) { New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null }

Copy-Into $appDir $RuntimeDir
Copy-Item (Join-Path $root 'launcher\冬墨.cmd') (Join-Path $RuntimeDir '冬墨.cmd') -Force

$toolsDir = Join-Path $RuntimeDir 'tools'
New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
$ps1 = Get-Content (Join-Path $root 'launcher\tools\update.ps1') -Raw -Encoding UTF8
[System.IO.File]::WriteAllText((Join-Path $toolsDir 'update.ps1'), $ps1, (New-Object System.Text.UTF8Encoding($true)))

Step ("本地副本已同步到 v$version：" + $RuntimeDir)

Write-Host ''
Write-Host "站点：$siteUrl" -ForegroundColor Green
Write-Host ("版本清单：$siteUrl/version.json")
Write-Host ''
