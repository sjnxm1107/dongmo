# 打 Android APK（不依赖 Gradle，直接用 aapt2 + javac + d8 + apksigner）
#
# 用法：双击 tools\打包APK.cmd，或 powershell -File tools\build-apk.ps1
# 产物：build\apk\冬墨-<版本>.apk
#
# ⚠ 编译必须在**纯英文路径**里做：aapt2 遇到中文路径会报
#   "failed to open directory"（本项目路径里有「5_程序\5.4_自开发软件\冬墨」）。
#   所以这里先把 android 工程拷到 %TEMP%\dm-apk-build 再编，最后把 apk 拷回来。
#
# 签名：密钥在 .keys\ 下。这个文件和密码丢了，以后就永远没法覆盖安装（只能卸载重装）。

$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$sdk = 'D:\5_程序\5.3_开发环境\android-sdk'
$bt = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
$src = Join-Path $root '打包\android'
$out = Join-Path $root 'build\apk'
$keys = Join-Path $root '.keys'
$keyFile = Join-Path $keys 'dongmo.keystore'
$keyInfo = Join-Path $keys 'keystore.txt'

# 纯英文的工作目录（关键：aapt2 不认中文路径）
$work = Join-Path $env:TEMP 'dm-apk-build'

$env:JAVA_HOME = 'C:\Program Files\Java\jdk-20'
$env:PATH = (Join-Path $env:JAVA_HOME 'bin') + ';' + $env:PATH

foreach ($p in @($bt, $androidJar, $src)) { if (-not (Test-Path $p)) { throw "缺东西：$p" } }

# 页面文件先同步到 打包\android\assets。不刷这一步，打出来的永远是上次的代码。
$aAssets = Join-Path $src 'assets'
if (-not (Test-Path $aAssets)) { New-Item -ItemType Directory -Force -Path $aAssets | Out-Null }
foreach ($item in @('index.html', 'manifest.webmanifest')) {
  Copy-Item (Join-Path $root $item) (Join-Path $aAssets $item) -Force
}
foreach ($d in @('css', 'js', 'assets')) {
  $dst = Join-Path $aAssets $d
  if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
  Copy-Item (Join-Path $root $d) $dst -Recurse -Force
}
Write-Host '页面文件已同步到 android\assets'

# 版本号从 js/settings.js 读，别两处维护
$settings = Get-Content (Join-Path $root 'js\settings.js') -Raw -Encoding UTF8
$ver = [regex]::Match($settings, "var VERSION = '([^']+)'").Groups[1].Value
if (-not $ver) { throw '读不到版本号' }
# versionCode 公式（必须和 js/settings.js、tools/publish.ps1 一致）：
#   major*10000000 + minor*100000 + patch*100    1.17.12 → 11701200
# 老规则是「去掉点号再乘 100」，1.18.0 反而比 1.17.12 小，会让更新永远判定为「不用更」。
$verParts = $ver -split '\.'
$vmaj = 0; $vmin = 0; $vpat = 0
if ($verParts.Length -gt 0) { [void][int]::TryParse($verParts[0], [ref]$vmaj) }
if ($verParts.Length -gt 1) { [void][int]::TryParse($verParts[1], [ref]$vmin) }
if ($verParts.Length -gt 2) { [void][int]::TryParse($verParts[2], [ref]$vpat) }
$code = [long]$vmaj * 10000000 + [long]$vmin * 100000 + [long]$vpat * 100
Write-Host "版本 $ver（versionCode $code）"

# ---- 签名密钥 ----
New-Item -ItemType Directory -Force -Path $keys | Out-Null
if (-not (Test-Path $keyFile) -or -not (Test-Path $keyInfo)) {
  if (Test-Path $keyFile) {
    Write-Host ''
    Write-Host '密钥文件在，但密码文件不见了（上一次生成到一半被打断）。' -ForegroundColor Yellow
    Write-Host "请手动删掉这个文件，然后重跑：`n  $keyFile" -ForegroundColor Yellow
    Write-Host '删掉后会重新生成一套新的密钥（还没有装过用它签名的 apk，所以不影响）。'
    exit 1
  }
  $pass = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 20 | ForEach-Object { [char]$_ })
  & (Join-Path $env:JAVA_HOME 'bin\keytool.exe') -genkeypair -keystore $keyFile -alias dongmo `
    -keyalg RSA -keysize 2048 -validity 10000 -storepass $pass -keypass $pass `
    -dname 'CN=Dongmo, OU=Self, O=sjnxm, L=Home, C=CN' 2>$null
  if (-not (Test-Path $keyFile)) { throw 'keytool 没生成密钥' }
  @"
冬墨 APK 签名密钥
==================
文件：$keyFile
别名：dongmo
密码：$pass

【这个文件和密码一定要备份】
签名密钥换了，装过旧版的手机就再也装不上新版（只能先卸载，数据全没）。
"@ | Set-Content $keyInfo -Encoding UTF8
  Write-Host "已生成签名密钥：$keyFile（密码存在 $keyInfo）"
}
$pass = [regex]::Match((Get-Content $keyInfo -Raw -Encoding UTF8), '密码：(\S+)').Groups[1].Value
if (-not $pass) { throw "读不到签名密码：$keyInfo" }

# ---- 准备纯英文工作目录 ----
Write-Host '准备编译目录…'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force -Path $work | Out-Null
Copy-Item (Join-Path $src 'res') (Join-Path $work 'res') -Recurse -Force
Copy-Item (Join-Path $src 'assets') (Join-Path $work 'assets') -Recurse -Force
Copy-Item (Join-Path $src 'src') (Join-Path $work 'src') -Recurse -Force
# 密钥也拷一份到英文目录，apksigner 同样不认中文路径
$jarLocal = Join-Path $work 'android.jar'
Copy-Item $androidJar $jarLocal -Force

$ksLocal = Join-Path $work 'signing.jks'
Copy-Item $keyFile $ksLocal -Force

# ---- 1. 编译资源 ----
Write-Host '编译资源…'
$resZip = Join-Path $work 'res.zip'
& (Join-Path $bt 'aapt2.exe') compile --dir (Join-Path $work 'res') -o $resZip
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $resZip)) { throw 'aapt2 compile 失败' }

# ---- 2. 链接（同时生成 R.java）----
Write-Host '链接资源…'
$gen = Join-Path $work 'gen'
New-Item -ItemType Directory -Force -Path $gen | Out-Null
$mfPath = Join-Path $work 'AndroidManifest.xml'
$mfText = Get-Content (Join-Path $src 'AndroidManifest.xml') -Raw -Encoding UTF8
$mfText = $mfText -replace 'android:versionCode="\d+"', "android:versionCode=`"$code`""
$mfText = $mfText -replace 'android:versionName="[^"]*"', "android:versionName=`"$ver`""
[IO.File]::WriteAllText($mfPath, $mfText, (New-Object Text.UTF8Encoding($false)))

$baseApk = Join-Path $work 'base.apk'
& (Join-Path $bt 'aapt2.exe') link -o $baseApk -I $jarLocal --manifest $mfPath `
  --java $gen `
  --min-sdk-version 24 --target-sdk-version 34 $resZip
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $baseApk)) { throw 'aapt2 link 失败' }

# ---- 3. 编译 Java ----
Write-Host '编译 Java…'
$classes = Join-Path $work 'classes'
New-Item -ItemType Directory -Force -Path $classes | Out-Null
$javaFiles = @()
$javaFiles += Get-ChildItem (Join-Path $work 'src') -Recurse -Filter *.java | Select-Object -ExpandProperty FullName
$javaFiles += Get-ChildItem $gen -Recurse -Filter *.java | Select-Object -ExpandProperty FullName
& javac --release 17 -encoding UTF-8 -classpath $jarLocal -d $classes @javaFiles 2>&1 | Select-Object -Last 15
if ($LASTEXITCODE -ne 0) { throw 'javac 失败' }

# ---- 4. dex ----
Write-Host '生成 dex…'
$dexDir = Join-Path $work 'dex'
New-Item -ItemType Directory -Force -Path $dexDir | Out-Null
$classFiles = Get-ChildItem $classes -Recurse -Filter *.class | Select-Object -ExpandProperty FullName
& (Join-Path $bt 'd8.bat') --lib $jarLocal --min-api 24 --output $dexDir @classFiles 2>$null
if (-not (Test-Path (Join-Path $dexDir 'classes.dex'))) { throw 'd8 没生成 classes.dex' }

# ---- 5. 塞 classes.dex + assets ----
# assets 自己加，不用 aapt2 的 -A：它在 Windows 上会把 "js/app.js" 写成 "js\app.js"，
# 那样 Android 里取不到这些文件，页面直接白屏。
Write-Host '打包 dex 和页面文件…'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Add-FileTo($zip, [string]$name, [string]$path) {
  $e = $zip.CreateEntry($name, [System.IO.Compression.CompressionLevel]::Optimal)
  $s = $e.Open()
  $b = [IO.File]::ReadAllBytes($path)
  $s.Write($b, 0, $b.Length)
  $s.Dispose()
}

$zip = [System.IO.Compression.ZipFile]::Open($baseApk, 'Update')
Add-FileTo $zip 'classes.dex' (Join-Path $dexDir 'classes.dex')

$assetRoot = (Resolve-Path (Join-Path $work 'assets')).Path
Get-ChildItem $assetRoot -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($assetRoot.Length + 1).Replace('\', '/')
  Add-FileTo $zip ('assets/' + $rel) $_.FullName
}
$zip.Dispose()

# ---- 6. 对齐 ----
Write-Host '对齐…'
$aligned = Join-Path $work 'aligned.apk'
& (Join-Path $bt 'zipalign.exe') -f -p 4 $baseApk $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

# ---- 7. 签名 ----
Write-Host '签名…'
$signed = Join-Path $work 'signed.apk'
# v1/v2/v3 全开：部分国产 ROM 的安装器只认 v1，纯 v2 包会报「安装包已损坏」。
# --min-sdk-version 21 是为了让 apksigner 生成完整的 v1 签名（manifest 里的 minSdk 仍是 24）。
& (Join-Path $bt 'apksigner.bat') sign --ks $ksLocal --ks-key-alias dongmo `
  --ks-pass "pass:$pass" --key-pass "pass:$pass" `
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true `
  --min-sdk-version 21 `
  --out $signed $aligned
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $signed)) { throw 'apksigner 签名失败' }

Write-Host '校验签名…'
& (Join-Path $bt 'apksigner.bat') verify --print-certs $signed 2>$null | Select-Object -First 3

# ---- 8. 拷回项目 ----
New-Item -ItemType Directory -Force -Path $out | Out-Null
$final = Join-Path $out "冬墨-$ver.apk"
if (Test-Path $final) { Remove-Item $final -Force }
Copy-Item $signed $final -Force

Write-Host ''
$mb = [Math]::Round((Get-Item $final).Length / 1MB, 2)
Write-Host "APK：$final（$mb MB）" -ForegroundColor Green
Write-Host '装到手机上，第一次打开时用「导入数据包」把旧数据搬过来。'

# ---- 9. 顺手放一份到桌面（传手机用），旧版本的删掉 ----
try {
  $desktop = [Environment]::GetFolderPath('Desktop')
  if ($desktop -and (Test-Path $desktop)) {
    Get-ChildItem $desktop -Filter '冬墨-手机版-*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
    $deskApk = Join-Path $desktop "冬墨-手机版-$ver.apk"
    Copy-Item $final $deskApk -Force
    Write-Host "已放到桌面：$deskApk" -ForegroundColor Green
  }
} catch {
  Write-Host "放桌面失败（不影响打包）：$($_.Exception.Message)" -ForegroundColor Yellow
}
