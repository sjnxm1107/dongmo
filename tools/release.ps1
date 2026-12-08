# 冬墨 · 打标签 + 发 GitHub Release
#
# 发完版跑一下：确保 vX.Y.Z 标签在远程，Release 有中文说明，APK 挂在附件里。
# 凭据从 git 的 credential helper 取，不需要单独配 token。
#
# 用法：powershell -File tools\release.ps1
#       powershell -File tools\release.ps1 -Version 1.18.1
#
# 踩过的坑：Invoke-RestMethod 发 JSON 时，字符串默认按 Latin-1 发出去，
# 中文到 GitHub 全变问号。必须自己转成 UTF-8 字节再发。

param(
  [string]$Version = '',
  [string]$Repo = 'sjnxm1107/dongmo',
  [switch]$SkipTag
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Step($m) { Write-Host ('  ' + $m) -ForegroundColor Cyan }

if (-not $Version) {
  $s = Get-Content (Join-Path $root 'js\settings.js') -Raw -Encoding UTF8
  $Version = [regex]::Match($s, "var VERSION = '([^']+)'").Groups[1].Value
}
if (-not $Version) { throw '读不到版本号' }
$tag = "v$Version"
Step "版本 $tag"

# ---------- 说明：从 CHANGELOG 抽 ----------
$notes = @()
$clPath = Join-Path $root 'docs\CHANGELOG.md'
if (Test-Path $clPath) {
  $cl = Get-Content $clPath -Raw -Encoding UTF8
  $m = [regex]::Match($cl, '(?m)^##\s*' + [regex]::Escape($Version) + '\s*[—\-]')
  if ($m.Success) {
    $rest = $cl.Substring($m.Index)
    $end = $rest.IndexOf("`n---")
    if ($end -lt 0) { $end = $rest.Length }
    $block = $rest.Substring(0, $end)
    $skip = $false
    foreach ($line in ($block -split "`r?`n")) {
      if ($line -match '^###\s*(.+)$') {
        $skip = ($Matches[1] -match '说明|测试|工程')
        continue
      }
      if ($skip) { continue }
      if ($line -match '^\s*-\s+(.+)$') {
        $t = $Matches[1].Trim() -replace '\*\*', '' -replace '`', ''
        if ($t.Length -gt 150) { $t = $t.Substring(0, 148) + '…' }
        $notes += $t
      }
    }
  }
}
if ($notes.Count -eq 0) { $notes = @("v$Version") }
$bodyText = ($notes | ForEach-Object { '- ' + $_ }) -join "`n"
Step ("更新说明 " + $notes.Count + " 条")

# ---------- token ----------
$env:GIT_TERMINAL_PROMPT = '0'
$cred = ("protocol=https`nhost=github.com`n`n" | git credential fill 2>$null) -join "`n"
$mt = [regex]::Match($cred, '(?m)^password=(.+)$')
if (-not $mt.Success) { throw '取不到 GitHub 凭据（git credential helper 里没有）' }
$token = $mt.Groups[1].Value.Trim()
$h = @{ Authorization = "Bearer $token"; 'User-Agent' = 'dongmo-release' }

# ---------- 标签 ----------
if (-not $SkipTag) {
  $exists = git ls-remote --tags origin $tag 2>$null
  if ($exists) {
    Step "标签 $tag 已在远程"
  } else {
    git tag -a $tag -m "$tag" 2>$null
    # git 会往 stderr 写进度，Stop 模式下会被当成异常打断后面的 Release
    try { git push --quiet origin $tag 2>$null } catch { }
    Step "已推送标签 $tag"
  }
}

# ---------- Release ----------
function Send-Json($uri, $method, $obj) {
  $json = $obj | ConvertTo-Json -Depth 5
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  return Invoke-RestMethod -Uri $uri -Method $method -Headers $h `
    -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 60
}

$rel = $null
try {
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/tags/$tag" -Headers $h -TimeoutSec 30
} catch {
  $rel = $null
}

if ($rel) {
  Step "Release 已存在，更新说明"
  $rel = Send-Json "https://api.github.com/repos/$Repo/releases/$($rel.id)" 'Patch' @{
    name = $tag
    body = $bodyText
  }
} else {
  Step '新建 Release'
  $rel = Send-Json "https://api.github.com/repos/$Repo/releases" 'Post' @{
    tag_name = $tag
    name = $tag
    body = $bodyText
    draft = $false
    prerelease = $false
  }
}

# ---------- 挂 APK ----------
$apk = Join-Path $root "build\apk\冬墨-$Version.apk"
if (-not (Test-Path $apk)) { $apk = Join-Path $root "release\dongmo-$Version.apk" }
if (Test-Path $apk) {
  $assets = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/$($rel.id)/assets" -Headers $h -TimeoutSec 30
  $first = @($assets | Where-Object { $_.name -like '*.apk' }) | Select-Object -First 1
  if ($first) {
    Step ("APK 已挂过：" + $first.browser_download_url)
  } else {
    $name = "dongmo-$Version.apk"
    $up = "https://uploads.github.com/repos/$Repo/releases/$($rel.id)/assets?name=$name"
    $r = Invoke-RestMethod -Uri $up -Method Post `
      -Headers @{ Authorization = "Bearer $token"; 'User-Agent' = 'dongmo-release' } `
      -ContentType 'application/vnd.android.package-archive' -InFile $apk -TimeoutSec 300
    Step ("APK 已挂上：" + $r.browser_download_url)
  }
} else {
  Step '没找到 APK，跳过附件'
}

Write-Host ''
Write-Host ("Release: " + $rel.html_url) -ForegroundColor Green
