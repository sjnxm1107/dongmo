# 冬墨 · 发到 Cloudflare Pages
#
# 产物目录 build\site 由 tools\publish.ps1 -SkipDeploy 生成（排版、清单、APK 都在里面）。
# 这个脚本只负责：组装 Pages 项目目录 → 推送 → 回读线上清单。
#
# 用法：
#   powershell -File tools\publish-cf.ps1                    # 部署
#   powershell -File tools\publish-cf.ps1 -CreateKv          # 第一次：建 KV 并记下 id
#   powershell -File tools\publish-cf.ps1 -SkipBuild         # 直接用现有 build\site
#
param(
  [string]$Project = 'dongmo',
  [switch]$CreateKv,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$site = Join-Path $root 'build\site'
$cfDir = Join-Path $root 'build\cf'
$kvFile = Join-Path $root 'cf\.kv.json'

$node = 'C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
$pnpm = 'C:\Users\24426\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'

function Step($msg) { Write-Host ('  ' + $msg) -ForegroundColor Cyan }
function Fail($msg) { Write-Host ('  ✗ ' + $msg) -ForegroundColor Red; exit 1 }

if (-not (Test-Path $node)) { Fail "找不到 node：$node" }
if (-not (Test-Path $pnpm)) { Fail "找不到 pnpm：$pnpm" }

$env:PATH = (Split-Path -Parent $node) + ';' + $env:PATH
$env:npm_config_registry = 'https://registry.npmmirror.com'

function Wrangler([string[]]$arguments) {
  $all = @($pnpm, '--package=wrangler@3', 'dlx', 'wrangler') + $arguments
  $out = & $node @all 2>&1
  return @{ code = $LASTEXITCODE; text = ($out -join "`n") }
}

# ---------- 0. 静态站 ----------

if (-not $SkipBuild) {
  Step '重新生成 build\site（publish -SkipDeploy）…'
  $p = Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', (Join-Path $PSScriptRoot 'publish.ps1'), '-SkipDeploy') -Wait -NoNewWindow -PassThru `
        -RedirectStandardOutput (Join-Path $root 'build\publish-cf-build.log') `
        -RedirectStandardError (Join-Path $root 'build\publish-cf-build.err')
  if ($p.ExitCode -ne 0) { Fail '生成静态站失败，看 build\publish-cf-build.log' }
}

if (-not (Test-Path (Join-Path $site 'manifest.json'))) { Fail 'build\site 里没有 manifest.json' }

# ---------- 1. KV ----------

$kvId = $null
if (Test-Path $kvFile) {
  $kv = Get-Content $kvFile -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($kv.id) { $kvId = $kv.id }
}

if ($CreateKv -or -not $kvId) {
  Step '创建 KV namespace（SYNC）…'
  $r = Wrangler @('kv:namespace', 'create', 'DONGMO_SYNC')
  Write-Host $r.text
  $m = [regex]::Match($r.text, 'id\s*=\s*"([a-f0-9]{32})"')
  if (-not $m.Success) { Fail '没解析到 KV id，看上面的输出（可能还没登录：wrangler login）' }
  $kvId = $m.Groups[1].Value
  $obj = [ordered]@{ name = 'DONGMO_SYNC'; id = $kvId }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $kvFile) | Out-Null
  [IO.File]::WriteAllText($kvFile, ($obj | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
  Step ("KV id 已记到 cf\.kv.json：" + $kvId)
}

# ---------- 2. 组装 Pages 项目 ----------

if (Test-Path $cfDir) { Remove-Item $cfDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $cfDir | Out-Null
Copy-Item $site (Join-Path $cfDir 'site') -Recurse -Force
Copy-Item (Join-Path $root 'cf\functions') (Join-Path $cfDir 'functions') -Recurse -Force

$toml = @"
name = "$Project"
pages_build_output_dir = "site"
compatibility_date = "2026-12-01"

[[kv_namespaces]]
binding = "SYNC"
id = "$kvId"
"@
[IO.File]::WriteAllText((Join-Path $cfDir 'wrangler.toml'), $toml, (New-Object Text.UTF8Encoding($false)))

# ---------- 3. 部署 ----------

Step "部署到 Cloudflare Pages（项目 $Project）…"
Push-Location $cfDir
try {
  $r = Wrangler @('pages', 'deploy', 'site', '--project-name', $Project, '--commit-dirty=true', '--branch', 'main')
} finally {
  Pop-Location
}
$r.text -split "`n" | Select-Object -Last 12 | ForEach-Object { Step $_ }
if ($r.code -ne 0) { Fail 'wrangler pages deploy 失败' }

# ---------- 4. 回读 ----------

$url = "https://$Project.pages.dev/manifest.json"
Step "回读 $url …"
$ok = $false
for ($i = 0; $i -lt 8; $i++) {
  try {
    $m = Invoke-RestMethod -Uri ($url + '?t=' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) -TimeoutSec 30
    if ($m.manifestVersion -eq 2) { $ok = $true; break }
  } catch { }
  Start-Sleep -Seconds 4
}

if ($ok) {
  Step ("线上已是 " + $m.channels.stable.versionName + "（versionCode " + $m.channels.stable.versionCode + "）")
  Write-Host ''
  Write-Host "站点：https://$Project.pages.dev" -ForegroundColor Green
} else {
  Step '回读没对上，可能需要等一会儿或看看项目设置'
}
