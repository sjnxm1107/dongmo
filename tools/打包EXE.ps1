# 打 Windows 桌面 exe（pywebview + PyInstaller，单个文件）
#
# 用法：powershell -NoProfile -File tools\打包EXE.ps1
# 产物：release\冬墨.exe（约 20-30MB，单文件，双击即用）
#
# 外壳和「文件快找」同一套做法：无边框 + 自绘标题栏 + 圆角 + 贴边缩放。

$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$proj = Join-Path $root '打包\桌面版'
$run  = Join-Path $root '运行'
$work = Join-Path $root 'build\exe-work'
$dist = Join-Path $root 'build\exe-dist'
$out  = Join-Path $root 'release'

$py = 'C:\Users\24426\AppData\Local\Programs\Python\Python311\python.exe'
if (-not (Test-Path $py)) { $py = 'C:\Windows\py.exe' }

foreach ($p in @($proj, $run, $py)) { if (-not (Test-Path $p)) { throw "缺东西：$p" } }

# 版本号从源码读
$settings = Get-Content (Join-Path $root 'js\settings.js') -Raw -Encoding UTF8
$ver = [regex]::Match($settings, "var VERSION = '([^']+)'").Groups[1].Value
Write-Host "打包 冬墨 v$ver"

# 图标（从 logo 生成 ico）
$ico = Join-Path $root 'assets\冬墨.ico'
if (-not (Test-Path $ico)) {
  Write-Host '生成图标…'
  $pyScript = @"
from PIL import Image
im = Image.open(r'$root\assets\logo-256.png').convert('RGBA')
im.save(r'$ico', sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print('ok')
"@
  $tmp = Join-Path $env:TEMP 'dm-make-ico.py'
  [IO.File]::WriteAllText($tmp, $pyScript, (New-Object Text.UTF8Encoding($false)))
  & $py $tmp 2>&1 | Out-Null
}

# 重新同步页面文件到 打包\桌面版\web\（PyInstaller 不打包它，打包后放到 exe 旁边）
$web = Join-Path $proj 'web'
if (Test-Path $web) { Remove-Item $web -Recurse -Force }
New-Item -ItemType Directory -Force -Path $web | Out-Null
Copy-Item (Join-Path $root 'index.html') $web -Force
Copy-Item (Join-Path $root 'manifest.webmanifest') $web -Force
foreach ($d in 'css','js','assets') { Copy-Item (Join-Path $root $d) (Join-Path $web $d) -Recurse -Force }

foreach ($d in @($work, $dist)) { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
New-Item -ItemType Directory -Force -Path $work, $dist, $out | Out-Null

Write-Host 'PyInstaller 打包中（一两分钟）…'
# 用 --onedir：单文件包每次启动都要把二十多 MB 解压到临时目录，冷启动要 3–5 秒。
# 目录模式启动不背包，页面文件也放在 exe 旁边，更新只换 web 目录。
& $py -m PyInstaller --noconfirm --clean --onedir --noconsole `
  --name '冬墨' `
  --icon $ico `
  --hidden-import clr `
  --hidden-import webview.platforms.edgechromium `
  --workpath $work --distpath $dist --specpath $work `
  (Join-Path $proj 'main.py') 2>&1 | Select-Object -Last 6

$outDir = Join-Path $dist '冬墨'
$exeIn = Join-Path $outDir '冬墨.exe'
if (-not (Test-Path $exeIn)) { throw '打包失败，看上面的日志（中间文件在 build\exe-work）' }

# 页面文件放到 exe 旁边（不打进包里）
$webOut = Join-Path $outDir 'web'
if (Test-Path $webOut) { Remove-Item $webOut -Recurse -Force }
Copy-Item (Join-Path $proj 'web') $webOut -Recurse -Force

$targetDir = Join-Path $out '冬墨'
# 冬墨开着的时候目录删不掉，新旧文件会混在一起（体积翻倍、行为诡异）
if (Get-Process -Name '冬墨' -ErrorAction SilentlyContinue) {
  throw '冬墨正在运行，先关掉再打包'
}
if (Test-Path $targetDir) { Remove-Item $targetDir -Recurse -Force }
Copy-Item $outDir $targetDir -Recurse -Force

# 老的单文件 exe 和新目录同名，留着会打架
$oldExe = Join-Path $out '冬墨.exe'
if (Test-Path $oldExe) { Remove-Item $oldExe -Force }

# 桌面快捷方式改到新位置
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) '冬墨.lnk'
if (Test-Path $lnk) {
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $targetDir '冬墨.exe'
  $s.WorkingDirectory = $targetDir
  $s.Save()
  Write-Host "快捷方式已指向 $targetDir\冬墨.exe"
}

$mb = [Math]::Round(((Get-ChildItem $targetDir -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
Write-Host ''
Write-Host "程序目录：$targetDir（$mb MB，onedir）"
