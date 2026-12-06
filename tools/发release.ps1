# 建 GitHub Release 并上传三个安装包（用 curl，避免 PowerShell 把二进制/JSON 搞坏）
$ErrorActionPreference = 'Continue'

$repo = 'sjnxm1107/dongmo'

# 版本号从源码读，别再手改
$settingsPath = 'D:\5_程序\5.4_自开发软件\冬墨\js\settings.js'
$ver = [regex]::Match((Get-Content $settingsPath -Raw -Encoding UTF8), "var VERSION = '([^']+)'").Groups[1].Value
if (-not $ver) { throw '读不到版本号' }
$tag = "v$ver"
$title = "冬墨 v$ver"
Write-Host "发 v$ver"
$bodyFile = Join-Path $env:TEMP 'dm-release-body.md'
$jsonFile = Join-Path $env:TEMP 'dm-release.json'
$respFile = Join-Path $env:TEMP 'dm-release-resp.json'

$git = 'D:\5_程序\5.3_开发环境\PortableGit\cmd\git.exe'
$inp = "protocol=https`nhost=github.com`n`n"
$out = $inp | & $git credential fill 2>$null
$tok = ($out | Select-String '^password=').Line -replace '^password=',''
if (-not $tok) { throw '取不到 GitHub token' }

$body = [IO.File]::ReadAllText($bodyFile, [Text.Encoding]::UTF8)
$payload = [ordered]@{ tag_name = $tag; name = $title; body = $body; draft = $false; prerelease = $false }
[IO.File]::WriteAllText($jsonFile, ($payload | ConvertTo-Json -Depth 4 -Compress), (New-Object Text.UTF8Encoding($false)))

Write-Host '创建 Release…'
& curl.exe -sS --ssl-no-revoke -X POST "https://api.github.com/repos/$repo/releases" `
  -H "Authorization: Bearer $tok" -H "Accept: application/vnd.github+json" `
  -H 'Content-Type: application/json' --data-binary "@$jsonFile" -o $respFile
$rel = Get-Content $respFile -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $rel.id) { throw ('创建失败：' + (Get-Content $respFile -Raw -Encoding UTF8)) }
Write-Host "Release id=$($rel.id)  $($rel.html_url)"

$upload = ($rel.upload_url -replace '\{.*\}$','')

$assets = @(
  @{ name = "dongmo-$ver-windows.exe"; path = 'D:\5_程序\5.4_自开发软件\冬墨\release\冬墨.exe'; type = 'application/octet-stream' },
  @{ name = "dongmo-$ver-android.apk"; path = "D:\5_程序\5.4_自开发软件\冬墨\build\apk\冬墨-$ver.apk"; type = 'application/vnd.android.package-archive' },
  @{ name = "dongmo-$ver-web.zip";     path = "D:\5_程序\5.4_自开发软件\冬墨\build\冬墨-$ver-web.zip"; type = 'application/zip' }
)

foreach ($a in $assets) {
  if (-not (Test-Path $a.path)) { Write-Host "跳过（没有文件）：$($a.name)"; continue }
  $mb = [Math]::Round((Get-Item $a.path).Length / 1MB, 2)
  Write-Host "上传 $($a.name)（$mb MB）…"
  $r = Join-Path $env:TEMP ('dm-asset-' + [guid]::NewGuid().ToString('N') + '.json')
  & curl.exe -sS --ssl-no-revoke -X POST "$upload`?name=$($a.name)" `
    -H "Authorization: Bearer $tok" -H "Accept: application/vnd.github+json" `
    -H "Content-Type: $($a.type)" --data-binary "@$($a.path)" -o $r
  $j = Get-Content $r -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($j.state -or $j.browser_download_url) {
    Write-Host "  成功：$($j.state)  $([Math]::Round($j.size/1MB,2)) MB"
  } else {
    Write-Host "  失败：$((Get-Content $r -Raw -Encoding UTF8))"
  }
}

Write-Host ''
Write-Host '最终检查：'
& curl.exe -sS --ssl-no-revoke "https://api.github.com/repos/$repo/releases/tags/$tag" `
  -H "Authorization: Bearer $tok" -H 'Accept: application/vnd.github+json' `
  -o $respFile
$fin = Get-Content $respFile -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host "  $($fin.name)"
$fin.assets | ForEach-Object { Write-Host ("  - {0}  {1} MB" -f $_.name, [Math]::Round($_.size/1MB,2)) }
Write-Host "  页面：$($fin.html_url)"
