# 冬墨 · 启动器
# 双击「冬墨.cmd」时先跑这个：问一下有没有新版本，有就换掉，再打开页面。
# 任何一步失败都只是"用本地这份打开"，不会挡住你。

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$feed = 'https://dongmo-app.netlify.app/version.json'
$logFile = Join-Path $root 'update.log'

try { $Host.UI.RawUI.WindowTitle = '冬墨' } catch { }

function Write-Log([string]$msg) {
  try {
    $line = ('[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg)
    Add-Content -Path $logFile -Value $line -Encoding UTF8
  } catch { }
}

function Open-App {
  $idx = Join-Path $root 'index.html'
  if (Test-Path $idx) { Start-Process $idx }
}

# 把 $srcDir 里的内容并进 $destDir（同名覆盖）。
# 不能直接用 Copy-Item 拷目录：目标目录已存在时它会把整个文件夹塞进去，变成 js\js。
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

function Get-Parts([string]$v) {
  $out = @()
  foreach ($p in ($v -split '\.')) {
    $n = 0
    $digits = ($p -replace '[^0-9]', '')
    if ($digits -and [int]::TryParse($digits, [ref]$n)) { $out += $n } else { $out += 0 }
  }
  return $out
}

function Test-Newer([string]$remote, [string]$local) {
  if ([string]::IsNullOrWhiteSpace($local)) { return $true }
  $a = @(Get-Parts $remote)
  $b = @(Get-Parts $local)
  $n = [Math]::Max($a.Count, $b.Count)
  for ($i = 0; $i -lt $n; $i++) {
    $x = 0; if ($i -lt $a.Count) { $x = $a[$i] }
    $y = 0; if ($i -lt $b.Count) { $y = $b[$i] }
    if ($x -ne $y) { return ($x -gt $y) }
  }
  return $false
}

$localFile = Join-Path $root 'version.txt'
$localVer = ''
if (Test-Path $localFile) {
  $localVer = (Get-Content $localFile -Raw -ErrorAction SilentlyContinue)
  if ($localVer) { $localVer = $localVer.Trim() }
}

Write-Host '冬墨：看看有没有新版本…'
$remote = $null
try {
  $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $raw = & curl.exe -sS --max-time 10 "${feed}?t=$stamp" 2>$null
  if ($raw) { $remote = $raw | ConvertFrom-Json }
} catch {
  Write-Log '取版本清单出错'
}

if (-not $remote -or -not $remote.version) {
  Write-Host '连不上更新源，直接用本地这份打开。'
  Write-Log '连不上更新源'
  Start-Sleep -Milliseconds 700
  Open-App
  exit
}

if (-not (Test-Newer $remote.version $localVer)) {
  Write-Host ('已是最新（v{0}），正在打开…' -f $localVer)
  Open-App
  exit
}

Write-Host ('发现新版本 v{0}（本地 v{1}），正在更新…' -f $remote.version, $localVer)

$zip = Join-Path $env:TEMP ('dongmo-' + $remote.version + '.zip')
$tmp = Join-Path $env:TEMP ('dongmo-new-' + [guid]::NewGuid().ToString('N'))

try {
  & curl.exe -sSL --max-time 180 -o $zip $remote.download 2>$null
  if (-not (Test-Path $zip)) { throw '下载失败' }

  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  & tar.exe -xf $zip -C $tmp 2>$null
  if (-not (Test-Path (Join-Path $tmp 'index.html'))) { throw '压缩包里没有 index.html' }

  # 先留一份旧的，万一新包有问题还能手工退回去
  $bak = Join-Path $root '_old'
  if (Test-Path $bak) { Remove-Item $bak -Recurse -Force -ErrorAction SilentlyContinue }
  New-Item -ItemType Directory -Force -Path $bak | Out-Null
  foreach ($item in @('index.html', 'css', 'js', 'assets')) {
    $src = Join-Path $root $item
    if (Test-Path $src) { Copy-Item $src (Join-Path $bak $item) -Recurse -Force -ErrorAction SilentlyContinue }
  }

  Copy-Into $tmp $root
  Set-Content -Path $localFile -Value $remote.version -Encoding UTF8 -NoNewline

  Write-Host ('更新到 v{0} 完成。' -f $remote.version)
  Write-Log ('更新成功：v{0} -> v{1}' -f $localVer, $remote.version)
} catch {
  Write-Host ('这次没更新成（' + $_.Exception.Message + '），先用本地这份打开。')
  Write-Log ('更新失败：' + $_.Exception.Message)
} finally {
  if (Test-Path $zip) { Remove-Item $zip -Force -ErrorAction SilentlyContinue }
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

Start-Sleep -Milliseconds 400
Open-App
