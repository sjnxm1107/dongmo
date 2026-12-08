# 冬墨 · 生成语音播报音频
#
# 手机没有中文语音引擎时，训练播报就哑了。这里用 Windows 自带的 zh-CN 语音
# （Microsoft Huihui）把用得到的词预先念成 mp3，打进 assets\voice\，
# 页面用 <audio> 直接播，不依赖系统的 TTS。
#
# 产出：
#   assets\voice\*.mp3        音频
#   js\voice-map.js           文本 → 文件名 的对照表（前端和这个脚本共用一份）
#
# 用法：powershell -File tools\make-voice.ps1
param(
  [string]$Voice = 'Microsoft Huihui Desktop'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'assets\voice'
$mapFile = Join-Path $root 'js\voice-map.js'
$tmp = Join-Path $env:TEMP 'dm-voice-wav'

Add-Type -AssemblyName System.Speech

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { throw '需要 ffmpeg' }

if (Test-Path $outDir) { Remove-Item $outDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

# ---------- 词表 ----------

$words = New-Object System.Collections.ArrayList

# 1. 数字（数数用）：一 … 一百
$cn = @('零','一','二','三','四','五','六','七','八','九')
function To-CN([int]$n) {
  if ($n -le 10) { if ($n -eq 10) { return '十' } else { return $cn[$n] } }
  if ($n -lt 20) { return '十' + $cn[$n % 10] }
  if ($n -lt 100) {
    $t = $cn[[Math]::Floor($n / 10)] + '十'
    $r = $n % 10
    if ($r -gt 0) { $t += $cn[$r] }
    return $t
  }
  return '一百'
}
for ($i = 1; $i -le 100; $i++) {
  [void]$words.Add([pscustomobject]@{ text = (To-CN $i); file = "n$i" })
}

# 2. 第 N 个动作（1–15）
$ord = @('一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五')
for ($i = 1; $i -le 15; $i++) {
  [void]$words.Add([pscustomobject]@{ text = ('第' + $ord[$i - 1] + '个动作'); file = "i$i" })
}

# 3. 固定口令
$fixed = @(
  @('开始', 's_start'),
  @('完成', 's_done'),
  @('训练结束', 's_end'),
  @('准备', 's_ready'),
  @('休息', 's_rest'),
  @('五秒后开始', 's_five'),
  @('组', 's_set'),
  @('第', 's_di'),
  @('组完成，现在休息', 's_setrest'),
  @('还有五秒', 's_fiveleft'),
  @('个', 's_rep')
)
foreach ($f in $fixed) {
  [void]$words.Add([pscustomobject]@{ text = $f[0]; file = $f[1] })
}

# 4. 动作名（50 个最常见的，按推/拉/腿/肩/手臂/核心排）
$acts = @(
  # 胸
  '卧推', '上斜卧推', '哑铃卧推', '上斜哑铃卧推', '俯卧撑', '双杠臂屈伸',
  '哑铃飞鸟', '上斜飞鸟', '器械推胸', '绳索夹胸',
  # 背
  '引体向上', '高位下拉', '杠铃划船', '哑铃划船', '坐姿划船', '面拉',
  '直臂下压', '硬拉', '耸肩', '山羊挺身',
  # 腿
  '深蹲', '前蹲', '腿举', '腿屈伸', '腿弯举', '罗马尼亚硬拉',
  '箭步蹲', '保加利亚分腿蹲', '站姿提踵', '臀桥', '髋外展',
  # 肩
  '推举', '哑铃推举', '侧平举', '前平举', '俯身飞鸟', '反向飞鸟', '阿诺德推举',
  # 手臂
  '杠铃弯举', '锤式弯举', '绳索弯举', '三头下压', '窄距卧推', '颈后臂屈伸',
  # 核心
  '卷腹', '平板支撑', '俄罗斯转体', '悬垂举腿', '仰卧起坐', '死虫'
)
$wi = 0
foreach ($a in $acts) {
  $wi++
  [void]$words.Add([pscustomobject]@{ text = $a; file = "w$wi" })
}

# ---------- 合成 ----------

Write-Host ("词表 " + $words.Count + " 条，用语音 " + $Voice)

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $synth.SelectVoice($Voice) } catch {
  Write-Host ('没找到 ' + $Voice + '，用默认语音') -ForegroundColor Yellow
}
$synth.Rate = 3      # 默认语速念数字太拖，训练里要短促一点
$synth.Volume = 100

$lens = @{}
$n = 0
foreach ($w in $words) {
  $wav = Join-Path $tmp ($w.file + '.wav')
  $mp3 = Join-Path $outDir ($w.file + '.mp3')
  $synth.SetOutputToWaveFile($wav)
  $synth.Speak($w.text)
  $synth.SetOutputToNull()

  & ffmpeg -y -hide_banner -loglevel error -i $wav -codec:a libmp3lame -b:a 32k -ac 1 -ar 22050 $mp3
  if (-not (Test-Path $mp3)) { throw ('合成失败：' + $w.text) }
  Remove-Item $wav -Force

  # 记下每段多长：训练播报要按实际时长排，不能凭固定间隔
  $dur = 0.0
  $raw = & ffprobe -v error -show_entries format=duration -of csv=p=0 $mp3 2>$null
  if ($raw -and [double]::TryParse(([string]$raw).Trim(), [ref]$dur) -and $dur -gt 0) {
    $lens[$w.file] = $dur
  } else {
    $lens[$w.file] = 1.0
  }

  $n++
  if ($n % 20 -eq 0) { Write-Host ("  已生成 " + $n + ' / ' + $words.Count) }
}
$synth.Dispose()

# ---------- 对照表 ----------

$pairs = $words | ForEach-Object {
  $k = $_.text.Replace('\', '\\').Replace('"', '\"')
  '  "' + $k + '": "' + $_.file + '"'
}
$body = $pairs -join ",`n"

$lenPairs = $words | ForEach-Object {
  $d = [Math]::Round([double]$lens[$_.file], 3)
  '  "' + $_.file + '": ' + $d.ToString([Globalization.CultureInfo]::InvariantCulture)
}
$lenBody = $lenPairs -join ",`n"

$js = @"
/* 冬墨 · 播报音频对照表（tools\make-voice.ps1 生成，别手改）
 * 手机没有语音引擎时，页面靠这张表找 assets\voice\<文件名>.mp3 来播。
 * VOICE_LEN 是每段多少秒——训练播报按它排时间，语音和屏幕才对得上。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};
  DM.VOICE_MAP = {
$body
  };
  DM.VOICE_LEN = {
$lenBody
  };
})(typeof window !== 'undefined' ? window : globalThis);
"@
[IO.File]::WriteAllText($mapFile, $js, (New-Object Text.UTF8Encoding($false)))

$size = [Math]::Round(((Get-ChildItem $outDir -File | Measure-Object Length -Sum).Sum) / 1KB, 0)
Write-Host ''
Write-Host ("音频 " + (Get-ChildItem $outDir -File).Count + " 个，共 " + $size + " KB → assets\voice\") -ForegroundColor Green
Write-Host ("对照表 → " + $mapFile)
