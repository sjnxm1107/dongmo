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
  [string]$RuntimeDir = 'D:\5_程序\5.4_自开发软件\冬墨\运行',
  # 低于这个 versionCode 的客户端必须更新（0 = 不强制）。
  # 例：-ForceBelow 11701200
  [long]$ForceBelow = 0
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

# ---------- 2.5 新更新框架的清单（manifest.json / manifest.js） ----------
# 三端共用一份：versionCode 比大小、稳定/测试两条渠道、强制更新线、包地址。
# versionCode 公式必须和 js/settings.js、APK 构建脚本一致：
#   major*10000000 + minor*100000 + patch*100   （1.17.12 → 11701200）

function Get-VersionCode([string]$v) {
  $p = $v -split '\.'
  $a = 0; $b = 0; $c = 0
  if ($p.Length -gt 0) { [void][int]::TryParse($p[0], [ref]$a) }
  if ($p.Length -gt 1) { [void][int]::TryParse($p[1], [ref]$b) }
  if ($p.Length -gt 2) { [void][int]::TryParse($p[2], [ref]$c) }
  return ([long]$a * 10000000 + [long]$b * 100000 + [long]$c * 100)
}

$vcode = Get-VersionCode $version
$isTest = ($version -match '(?i)beta|alpha|rc')

# APK 一起发（build\apk 或 release 里有就带上）
$apkName = "dongmo-$version.apk"
$apkFile = $null
foreach ($cand in @(
  (Join-Path $root "build\apk\$apkName"),
  (Join-Path $root "build\apk\冬墨-$version.apk"),
  (Join-Path $root "release\$apkName")
)) {
  if (Test-Path $cand) { $apkFile = $cand; break }
}
$apkSize = 0
$apkSha = $null
if ($apkFile) {
  Copy-Item $apkFile (Join-Path $siteDir $apkName) -Force
  $apkSize = (Get-Item (Join-Path $siteDir $apkName)).Length
  $apkSha = (Get-FileHash (Join-Path $siteDir $apkName) -Algorithm SHA256).Hash.ToLower()
  Step ("APK " + [Math]::Round($apkSize / 1MB, 1) + " MB")
} else {
  Step '这版没有 APK（只发网页/桌面）'
}

$entry = [ordered]@{
  versionCode            = $vcode
  versionName            = $version
  releaseDate            = $date
  notes                  = $notes
  web                    = 'dongmo-latest.zip'
  webSize                = (Get-Item $appZip).Length
  webSha256              = (Get-FileHash $appZip -Algorithm SHA256).Hash.ToLower()
  apk                    = $(if ($apkFile) { $apkName } else { $null })
  apkSize                = $apkSize
  apkSha256              = $apkSha
  forceInstallLessVersion = $ForceBelow
  isStable               = (-not $isTest)
}

# 发测试版时，稳定渠道要保留线上上一版，别把正式用户挡在门外
$prevStable = $null
if ($isTest) {
  try {
    $prev = Invoke-RestMethod -Uri "$siteUrl/manifest.json?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" -TimeoutSec 15
    if ($prev -and $prev.channels -and $prev.channels.stable) { $prevStable = $prev.channels.stable }
  } catch { }
}

$manifest = [ordered]@{
  manifestVersion = 2
  app             = 'dongmo'
  packageName     = 'com.sjnxm.dongmo'
  generatedAt     = (Get-Date).ToString('o')
  channels        = [ordered]@{
    stable = $(if ($isTest) { $prevStable } else { $entry })
    test   = $(if ($isTest) { $entry } else { $null })
  }
  sources         = @($siteUrl + '/')
}
$mJson = $manifest | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText((Join-Path $siteDir 'manifest.json'), $mJson, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $siteDir 'manifest.js'),
  ('DM.remoteManifest = ' + $mJson + ';' + "`n"), (New-Object System.Text.UTF8Encoding($false)))
Step ("清单 versionCode " + $vcode + $(if ($isTest) { "（测试版）" } else { "（稳定版）" }))

$headers = @(
  '/version.json',
  '  Cache-Control: no-store',
  '/version.js',
  '  Cache-Control: no-store',
  '/manifest.json',
  '  Cache-Control: no-store',
  '/manifest.js',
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
  # 换到腾讯云 COS：Netlify 免费额度用完就锁死部署，这里不再碰它
  $py = 'C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
  if (-not (Test-Path $py)) { Fail '找不到 python（上传要用）' }

  $env:TENCENTCLOUD_SECRET_ID = [Environment]::GetEnvironmentVariable('TENCENTCLOUD_SECRET_ID', 'User')
  $env:TENCENTCLOUD_SECRET_KEY = [Environment]::GetEnvironmentVariable('TENCENTCLOUD_SECRET_KEY', 'User')
  if (-not $env:TENCENTCLOUD_SECRET_ID) { Fail '用户环境变量里没有 TENCENTCLOUD_SECRET_ID' }

  Step '上传到腾讯云 COS…'
  $outLog = Join-Path $build 'deploy-cos.log'
  $errLog = $outLog + '.err'
  $cosArgs = @((Join-Path $root 'tools\deploy-cos.py'), '--site', $siteDir)
  $p = Start-Process -FilePath $py -ArgumentList $cosArgs -Wait -NoNewWindow `
        -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
  if (Test-Path $outLog) { Get-Content $outLog -Tail 6 | ForEach-Object { Step $_ } }
  if ($p.ExitCode -ne 0) {
    if (Test-Path $errLog) { Get-Content $errLog -Tail 8 | ForEach-Object { Step $_ } }
    Fail '上传失败，看 build\deploy-cos.log'
  }

  Step '回读线上清单…'
  $manifestUrl = 'https://dongmo-1554228611.cos.ap-guangzhou.myqcloud.com/manifest.json'
  $ok = $false
  for ($i = 0; $i -lt 6; $i++) {
    try {
      $live = Invoke-RestMethod -Uri ($manifestUrl + '?t=' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) -TimeoutSec 25
      if ($live.channels.stable.versionName -eq $version) { $ok = $true; break }
    } catch { }
    Start-Sleep -Seconds 3
  }
  if ($ok) { Step ("线上已是 v" + $version) } else { Step '回读没对上，稍后自己刷新看一眼' }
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

# ---------- 5. 打标签 / 发 GitHub Release ----------

if (-not $SkipDeploy) {
  Step '打标签、发 GitHub Release…'
  try {
    $relScript = Join-Path $PSScriptRoot 'release.ps1'
    if (Test-Path $relScript) {
      # 用 Start-Process 重定向：release.ps1 里 git 会往 stderr 写东西，
      # 直接 & 调用在 $ErrorActionPreference='Stop' 下会被当成异常打断。
      $relOut = Join-Path $build 'release.log'
      $rp = Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass',
              '-File', $relScript, '-Version', $version) -Wait -NoNewWindow -PassThru `
            -RedirectStandardOutput $relOut -RedirectStandardError ($relOut + '.err')
      if (Test-Path $relOut) { Get-Content $relOut -Encoding UTF8 -Tail 6 | ForEach-Object { Step $_ } }
      if ($rp.ExitCode -ne 0) { Step 'Release 那步没成（不影响已经发出去的版本）' }
    }
  } catch {
    Step 'Release 那步出错（不影响已经发出去的版本）'
  }
}

Write-Host ''
Write-Host "站点：https://dongmo-1554228611.cos-website.ap-guangzhou.myqcloud.com" -ForegroundColor Green
Write-Host "版本清单：https://dongmo-1554228611.cos.ap-guangzhou.myqcloud.com/manifest.json"
Write-Host "同步接口：https://1554228611-ecunhbfhx3.ap-guangzhou.tencentscf.com/"
Write-Host ''
