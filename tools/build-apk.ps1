# 打 Android APK（不依赖 Gradle，直接 aapt2 + javac + d8 + apksigner）
#
# 用法：powershell -NoProfile -File tools\build-apk.ps1
# 产物：build\apk\冬墨-<版本>-<日期>.apk
#
# 签名：第一次会自动生成 keystore，放在 .keys\ 下。
#       这个文件和密码丢了，以后就永远没法覆盖安装（只能卸载重装），一定要备份。

$ErrorActionPreference = 'Continue'   # 原生工具往 stderr 写字时别当错误

$root = Split-Path -Parent $PSScriptRoot
$sdk = 'D:\5_程序\5.3_开发环境\android-sdk'
$bt = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
$src = Join-Path $root '打包\android'
$out = Join-Path $root 'build\apk'
$work = Join-Path $root 'build\apk-work'
$keys = Join-Path $root '.keys'
$keystore = Join-Path $keys 'dongmo.keystore'
$keyInfo = Join-Path $keys 'keystore.txt'

$env:JAVA_HOME = 'C:\Program Files\Java\jdk-20'

foreach ($p in @($bt, $androidJar, $src)) { if (-not (Test-Path $p)) { throw "缺东西：$p" } }

# 版本号从 js/settings.js 里读，别两处维护
$settings = Get-Content (Join-Path $root 'js\settings.js') -Raw -Encoding UTF8
$ver = [regex]::Match($settings, "var VERSION = '([^']+)'").Groups[1].Value
if (-not $ver) { throw '读不到版本号' }
$code = ([int]($ver -replace '\.', '')) * 100
Write-Host "版本 $ver（versionCode $code）"

# ---- 签名 ----
New-Item -ItemType Directory -Force -Path $keys | Out-Null
if (-not (Test-Path $keystore)) {
  $pass = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 20 | ForEach-Object { [char]$_ })
  $keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
  & $keytool -genkeypair -keystore $keystore -alias dongmo -keyalg RSA -keysize 2048 -validity 10000 `
    -storepass $pass -keypass $pass -dname 'CN=Dongmo, OU=Self, O=sjnxm, L=Home, C=CN' 2>$null
  @"
冬墨 APK 签名密钥
==================
文件：$keystore
别名：dongmo
密码：$pass

【这个文件和密码一定要备份】
签名的密钥换了，装过旧版的手机就再也装不上新版（只能先卸载，数据全没）。
"@ | Set-Content $keyInfo -Encoding UTF8
  if (-not (Test-Path $keystore)) { throw 'keytool 没生成密钥' }
  Write-Host "已生成签名密钥：$keystore（密码存在 $keyInfo）"
}
$pass = [regex]::Match((Get-Content $keyInfo -Raw -Encoding UTF8), '密码：(\S+)').Groups[1].Value
if (-not $pass) {
  Write-Host ''
  Write-Host '签名密钥在，但密码文件不见了（通常是上一次生成到一半被打断）。' -ForegroundColor Yellow
  Write-Host "请手动删掉这个文件，然后重跑：`n  $keystore" -ForegroundColor Yellow
  Write-Host '删掉后会重新生成一套新的密钥（这台机器上还没有装过用它签名的 apk，所以不影响）。'
  exit 1
}

# ---- 清理 ----
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force -Path $work, $out | Out-Null

# ---- 1. 编译资源 ----
Write-Host '编译资源…'
$aapt2 = Join-Path $bt 'aapt2.exe'
& $aapt2 compile --dir (Join-Path $src 'res') -o (Join-Path $work 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile 失败' }

# ---- 2. 链接（同时生成 R.java）----
Write-Host '链接资源…'
$gen = Join-Path $work 'gen'
New-Item -ItemType Directory -Force -Path $gen | Out-Null
$baseApk = Join-Path $work 'base.apk'
$manifest = Join-Path $src 'AndroidManifest.xml'
$mfText = Get-Content $manifest -Raw -Encoding UTF8
$mfText = $mfText.Replace('android:versionCode="11700"', "android:versionCode=`"$code`"")
$mfText = $mfText.Replace('android:versionName="1.17.0"', "android:versionName=`"$ver`"")
$mfPath = Join-Path $work 'AndroidManifest.xml'
[IO.File]::WriteAllText($mfPath, $mfText, (New-Object Text.UTF8Encoding($false)))

& $aapt2 link -o $baseApk -I $androidJar --manifest $mfPath `
  -A (Join-Path $src 'assets') --java $gen `
  --min-sdk-version 24 --target-sdk-version 34 `
  (Join-Path $work 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link 失败' }

# ---- 3. 编译 Java ----
Write-Host '编译 Java…'
$classes = Join-Path $work 'classes'
New-Item -ItemType Directory -Force -Path $classes | Out-Null
$javaFiles = @()
$javaFiles += Get-ChildItem (Join-Path $src 'src') -Recurse -Filter *.java | Select-Object -ExpandProperty FullName
$javaFiles += Get-ChildItem $gen -Recurse -Filter *.java | Select-Object -ExpandProperty FullName
$javac = Join-Path $env:JAVA_HOME 'bin\javac.exe'
& $javac --release 17 -encoding UTF-8 -classpath $androidJar -d $classes @javaFiles 2>$null
if ($LASTEXITCODE -ne 0) { throw 'javac 失败' }

# ---- 4. dex ----
Write-Host '生成 dex…'
$dexDir = Join-Path $work 'dex'
New-Item -ItemType Directory -Force -Path $dexDir | Out-Null
$classFiles = Get-ChildItem $classes -Recurse -Filter *.class | Select-Object -ExpandProperty FullName
$d8 = Join-Path $bt 'd8.bat'
& $d8 --lib $androidJar --min-api 24 --output $dexDir @classFiles 2>$null
if (-not (Test-Path (Join-Path $dexDir 'classes.dex'))) { throw 'd8 没生成 classes.dex' }

# ---- 5. 把 classes.dex 塞进 apk ----
Write-Host '打包 dex…'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($baseApk, 'Update')
$entry = $zip.CreateEntry('classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)
$s = $entry.Open()
$bytes = [IO.File]::ReadAllBytes((Join-Path $dexDir 'classes.dex'))
$s.Write($bytes, 0, $bytes.Length)
$s.Dispose()
$zip.Dispose()

# ---- 6. 对齐 ----
Write-Host '对齐…'
$aligned = Join-Path $work 'aligned.apk'
& (Join-Path $bt 'zipalign.exe') -f -p 4 $baseApk $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

# ---- 7. 签名 ----
Write-Host '签名…'
$apkName = "冬墨-$ver.apk"
$finalApk = Join-Path $out $apkName
if (Test-Path $finalApk) { Remove-Item $finalApk -Force }
& (Join-Path $bt 'apksigner.bat') sign --ks $keystore --ks-key-alias dongmo `
  --ks-pass "pass:$pass" --key-pass "pass:$pass" `
  --out $finalApk $aligned
if ($LASTEXITCODE -ne 0) { throw 'apksigner 签名失败' }

Write-Host '校验签名…'
& (Join-Path $bt 'apksigner.bat') verify --print-certs $finalApk 2>$null

$mb = [Math]::Round((Get-Item $finalApk).Length / 1MB, 2)
Write-Host ''
Write-Host "APK：$finalApk（$mb MB）"
