/* 冬墨 · 语音播报
 *
 * 三层，能用哪层用哪层：
 *   1. Android 原生 TextToSpeech（window.AndroidTts）
 *   2. 浏览器 speechSynthesis（电脑 / 网页）
 *   3. 预生成音频 assets/voice/*.mp3 —— 手机没有中文语音引擎时的兜底，
 *      只能说词表里的词（数字、第 N 个动作、常见动作名、开始/完成）
 *
 * 前两层能读任意文字，第三层只能说固定词。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var audioCache = {};
  var playing = null;

  function bridge() {
    var b = root.AndroidTts;
    if (!b) return null;
    try { if (typeof b.speak !== 'function') return null; } catch (e) { return null; }
    return b;
  }

  function hasWeb() {
    return !!(root.speechSynthesis && root.SpeechSynthesisUtterance);
  }

  function map() { return DM.VOICE_MAP || {}; }

  function hasAudio() {
    var m = map();
    for (var k in m) { if (Object.prototype.hasOwnProperty.call(m, k)) return true; }
    return false;
  }

  /** 系统/浏览器语音能不能读任意文字 */
  function canReadAny() {
    var b = bridge();
    if (b) {
      try {
        if (typeof b.available !== 'function' || b.available()) return true;
      } catch (e) { /* 桥坏了当没有 */ }
    }
    return hasWeb();
  }

  /** 能不能出声：三层里有一层就行 */
  function ready() {
    return canReadAny() || hasAudio();
  }

  function reason() {
    if (ready()) return '';
    if (root.AndroidTts) return '手机没有中文语音引擎，内置音频也没找到（重新装一次冬墨试试）';
    return '这个环境没法出声';
  }

  function voiceName() {
    if (canReadAny()) {
      var b = bridge();
      if (b && typeof b.engine === 'function') {
        try { return String(b.engine() || ''); } catch (e) { return ''; }
      }
      if (hasWeb()) {
        try {
          var vs = root.speechSynthesis.getVoices() || [];
          for (var i = 0; i < vs.length; i++) {
            if (/^zh/i.test(vs[i].lang || '') || /Chinese|中文|普通话/i.test(vs[i].name || '')) {
              return vs[i].name || '';
            }
          }
        } catch (e) { /* 忽略 */ }
      }
    }
    return '';
  }

  /** 现在实际走哪条播报通道：tts / web / audio */
  function path() {
    var b = bridge();
    if (b) {
      try { if (typeof b.available !== 'function' || b.available()) return 'tts'; } catch (e) { /* 往下走 */ }
    }
    if (hasWeb()) return 'web';
    return 'audio';
  }

  /** 这句话大约播多久（秒）：TTS 按字数估，内置音频按文件时长 */
  function estLen(text) {
    var s = String(text == null ? '' : text);
    var p = path();
    if (p === 'tts') return Math.max(0.25, s.length * 0.24);
    if (p === 'web') return Math.max(0.25, s.length * 0.22);
    return lenOf(s);
  }

  /** 这个词的音频有多长（秒）；没有就按 1.2 估 */
  function lenOf(text) {
    var f = map()[String(text == null ? '' : text).trim()];
    if (!f) return 1.2;
    var L = root.DM && root.DM.VOICE_LEN;
    var d = L && L[f];
    return (typeof d === 'number' && d > 0) ? d : 1.2;
  }

  /** 词库里有没有这个词（有就能用音频读出来） */
  function hasWord(text) {
    var k = String(text == null ? '' : text).trim();
    return !!k && Object.prototype.hasOwnProperty.call(map(), k);
  }

  /** 播一个预生成的词；没这个词返回 false */
  function playWord(text) {
    var file = map()[String(text == null ? '' : text).trim()];
    if (!file) return false;

    // App 里优先用原生播放器：WebView 的自动播放策略会在 setTimeout 里
    // 掐掉 <audio>，之前的「只响第一声」就是它。
    var b = bridge();
    if (b && typeof b.playAsset === 'function') {
      try { b.playAsset(file); playing = null; return true; } catch (e) { /* 落到下面的 audio */ }
    }

    try {
      var a = audioCache[file];
      if (!a) {
        a = new root.Audio('assets/voice/' + file + '.mp3');
        a.preload = 'auto';
        audioCache[file] = a;
      }
      try { a.pause(); a.currentTime = 0; } catch (e) { /* 没播过会报错，忽略 */ }
      var p = a.play();
      if (p && p.catch) p.catch(function () { /* 自动播放被拦，静默 */ });
      playing = a;
      return true;
    } catch (e) {
      return false;
    }
  }

  function speak(text, opts) {
    opts = opts || {};
    var t = String(text == null ? '' : text).trim();
    if (!t) return false;
    var rate = Number(opts.rate) > 0 ? Number(opts.rate) : 1;

    // 桥在 ≠ 引擎能用。手机上的 TTS 引擎坏着的时候，b.speak 是空转，
    // 这里必须先问 available()，否则永远走不到内置音频。
    var b = bridge();
    if (b) {
      var usable = true;
      try {
        if (typeof b.available === 'function') usable = !!b.available();
      } catch (e) { usable = false; }
      if (usable) {
        try { b.speak(t, rate); return true; } catch (e) { /* 桥失败，往下走 */ }
      }
    }

    if (hasWeb()) {
      try {
        var u = new root.SpeechSynthesisUtterance(t);
        u.lang = 'zh-CN';
        u.rate = rate;
        root.speechSynthesis.speak(u);
        return true;
      } catch (e) { /* 往下走 */ }
    }

    return playWord(t);
  }

  function stop() {
    var b = bridge();
    if (b) {
      try { b.stop(); } catch (e) { /* 忽略 */ }
      try { if (typeof b.stopAsset === 'function') b.stopAsset(); } catch (e) { /* 忽略 */ }
    }
    if (hasWeb()) { try { root.speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } }
    if (playing) {
      try { playing.pause(); playing.currentTime = 0; } catch (e) { /* 忽略 */ }
      playing = null;
    }
  }

  DM.voice = {
    ready: ready,
    canReadAny: canReadAny,
    hasAudio: hasAudio,
    reason: reason,
    voiceName: voiceName,
    speak: speak,
    playWord: playWord,
    hasWord: hasWord,
    lenOf: lenOf,
    path: path,
    estLen: estLen,
    stop: stop,
    hasNative: function () { return !!bridge(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
