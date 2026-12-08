/* 冬墨 · 更新检查
 *
 * 一份清单管三端（manifest.json）：
 *   - 稳定版 / 测试版两条渠道
 *   - versionCode 比大小（数字，永远单调增）
 *   - forceInstallLessVersion：低于这条线必须装
 *   - 更新说明、安装包地址
 *
 * 拿清单用 <script>（file:// 下 fetch 会被 CORS 拦），多源依次回退。
 * 装的动作分三端：Android 交给原生下载安装；桌面版下载后下次启动生效；网页刷新。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var SOURCES = [
    'https://dongmo-1554228611.cos.ap-guangzhou.myqcloud.com/',
    'https://dongmo-app.netlify.app/'   // 老站兜底：新站抽风时还能查一次
  ];
  var SKIP_KEY = 'dongmo:skipVersion';
  var CHANNEL_KEY = 'dongmo:channel';
  var CHECK_KEY = 'dongmo:lastCheckAt';
  var TIMEOUT = 15000;   // 国内连 Netlify 首访能到 10 秒，9 秒容易假超时
  var MANIFEST_VERSION = 2;

  var state = {
    checking: false,
    manifest: null,
    channel: 'stable',
    error: null,
    at: null,
    latest: null,      // 选中渠道的那一版
    hasUpdate: false,
    forced: false,
    source: null
  };

  function current() { return DM.VERSION_TEXT || '0.0.0'; }

  function currentCode() {
    if (typeof DM.VERSION_CODE === 'number') return DM.VERSION_CODE;
    return codeOf(current());
  }

  function isHosted() {
    return root.location && root.location.protocol !== 'file:';
  }

  function isAndroidApp() {
    var ua = String((root.navigator && root.navigator.userAgent) || '');
    return /Android/i.test(ua) && /^file:$/.test(String(root.location && root.location.protocol || ''));
  }

  function isDesktop() {
    return !!(DM.shell && DM.shell.isDesktop && DM.shell.isDesktop());
  }

  /* ---------------- 版本号 ---------------- */

  /** 1.17.12 → 1*10000000 + 17*100000 + 12*100 = 11701200（与发版脚本一致） */
  function codeOf(v) {
    var p = String(v == null ? '' : v).split('.');
    function n(x) { var k = parseInt(x, 10); return isFinite(k) ? k : 0; }
    return n(p[0]) * 10000000 + n(p[1]) * 100000 + n(p[2]) * 100;
  }

  /** 老接口：a 比 b 新返回 1，旧返回 -1，一样返回 0 */
  function compareVersion(a, b) {
    var pa = String(a == null ? '' : a).split('.');
    var pb = String(b == null ? '' : b).split('.');
    // 超过三段（正常不会出现）就逐段比，别把第 4 段吃掉
    if (pa.length > 3 || pb.length > 3) {
      var n = Math.max(pa.length, pb.length);
      for (var i = 0; i < n; i++) {
        var x = parseInt(pa[i], 10) || 0;
        var y = parseInt(pb[i], 10) || 0;
        if (x !== y) return x > y ? 1 : -1;
      }
      return 0;
    }
    var A = codeOf(a), B = codeOf(b);
    return A === B ? 0 : (A > B ? 1 : -1);
  }

  function isTestName(v) {
    return /beta|alpha|rc/i.test(String(v || ''));
  }

  /* ---------------- 渠道 ---------------- */

  function readChannel() {
    try {
      var v = localStorage.getItem(CHANNEL_KEY);
      if (v === 'test' || v === 'stable') return v;
    } catch (e) { /* 忽略 */ }
    return isTestName(current()) ? 'test' : 'stable';
  }

  function saveChannel(c) {
    try { localStorage.setItem(CHANNEL_KEY, c); } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 读清单 ---------------- */

  function loadManifest(done) {
    var sources = SOURCES.slice();
    var settled = false;
    function finish(m, err, src) {
      if (settled) return;
      settled = true;
      done(m, err, src);
    }

    function tryAt(i) {
      if (i >= sources.length) { finish(null, '所有更新源都连不上', null); return; }
      var base = sources[i];
      var s = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); tryAt(i + 1); }, TIMEOUT);

      function cleanup() {
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
      }

      s.onload = function () {
        cleanup();
        var m = DM.remoteManifest;
        if (m && m.channels && m.manifestVersion >= MANIFEST_VERSION) {
          finish(m, null, base);
        } else {
          tryAt(i + 1);
        }
      };
      s.onerror = function () { cleanup(); tryAt(i + 1); };

      DM.remoteManifest = null;
      s.src = base.replace(/\/+$/, '') + '/manifest.js?t=' + Date.now();
      document.head.appendChild(s);
    }

    tryAt(0);
  }

  /**
   * 老式清单兜底：线上还没换成 manifest 时，退回读 version.js。
   * 没有这一步，没发新清单的站点会让「检查更新」永远显示「连不上」。
   */
  function legacyManifest(rv, base) {
    var name = String(rv.version || '0.0.0');
    return {
      manifestVersion: 1,
      legacy: true,
      channels: {
        stable: {
          versionCode: codeOf(name),
          versionName: name,
          releaseDate: rv.date || '',
          notes: rv.notes || [],
          web: rv.download || 'dongmo-latest.zip',
          apk: null,
          apkSize: 0,
          forceInstallLessVersion: 0,
          isStable: true
        },
        test: null
      },
      sources: [base]
    };
  }

  function loadLegacy(base, cb) {
    var s = document.createElement('script');
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      cleanup();
      cb(null, '超时');
    }, TIMEOUT);

    function cleanup() {
      clearTimeout(timer);
      if (s.parentNode) s.parentNode.removeChild(s);
    }

    s.onload = function () {
      if (settled) return;
      settled = true;
      cleanup();
      var rv = DM.remoteVersion;
      if (!rv || !rv.version) { cb(null, '内容不对'); return; }
      cb(legacyManifest(rv, base), null);
    };
    s.onerror = function () {
      if (settled) return;
      settled = true;
      cleanup();
      cb(null, '连不上');
    };

    DM.remoteVersion = null;
    s.src = base.replace(/\/+$/, '') + '/version.js?t=' + Date.now();
    document.head.appendChild(s);
  }

  function loadFeed(done) {
    loadManifest(function (m, err, src) {
      if (m) { done(m, null, src); return; }
      var base = SOURCES[0] || '';
      if (!base) { done(null, err, null); return; }
      loadLegacy(base, function (m2, err2) {
        done(m2, m2 ? null : (err2 || err), base);
      });
    });
  }

  /* ---------------- 判断 ---------------- */

  function pickChannel(m, ch) {
    var channels = (m && m.channels) || {};
    var c = channels[ch];
    if (c && c.versionName) return c;
    return channels.stable || null;
  }

  function evaluate() {
    var m = state.manifest;
    if (!m) { state.latest = null; state.hasUpdate = false; state.forced = false; return; }
    var latest = pickChannel(m, state.channel);
    state.latest = latest;
    if (!latest) { state.hasUpdate = false; state.forced = false; return; }
    state.hasUpdate = (latest.versionCode || codeOf(latest.versionName)) > currentCode();
    state.forced = !!(latest.forceInstallLessVersion &&
      latest.forceInstallLessVersion > currentCode());
  }

  /* ---------------- 提示 ---------------- */

  function skipped(v) {
    try { return localStorage.getItem(SKIP_KEY) === String(v); } catch (e) { return false; }
  }

  function skip(v) {
    try { localStorage.setItem(SKIP_KEY, String(v)); } catch (e) { /* 忽略 */ }
  }

  function markChecked() {
    try { localStorage.setItem(CHECK_KEY, new Date().toISOString()); } catch (e) { /* 忽略 */ }
  }

  function readCheckAt() {
    try { return localStorage.getItem(CHECK_KEY); } catch (e) { return null; }
  }

  function howText() {
    if (isAndroidApp()) return '点「下载并安装」，装完直接就是新版；数据都在。';
    if (isDesktop()) return '先下载，关掉冬墨再打开就换好了。数据不受影响。';
    if (isHosted()) return '你现在用的是线上版：刷新一下页面就是最新。';
    return '你现在用的是电脑上的本地版：关掉这个页面，双击桌面上的「冬墨」图标，它会把新版本换好再打开。';
  }

  function actionText() {
    if (isAndroidApp()) return '下载并安装';
    if (isDesktop()) return '下载更新';
    if (isHosted()) return '刷新页面';
    return '去下载';
  }

  function showNotice() {
    var r = state.latest;
    if (!r) return;

    var notes = (r.notes || []).slice(0, 8);
    var list = notes.length
      ? '<ul class="updlist">' + notes.map(function (x) { return '<li>' + DM.util.esc(x) + '</li>'; }).join('') + '</ul>'
      : '<p class="dim">这次没写更新说明。</p>';

    var body = '<p class="modal__text">' +
      '<b>冬墨 v' + DM.util.esc(r.versionName) + '</b>' +
      (r.releaseDate ? ' · ' + DM.util.esc(r.releaseDate) : '') +
      '（当前 v' + DM.util.esc(current()) + '）' +
      (state.channel === 'test' ? ' · 测试版' : '') + '</p>' +
      '<div class="updbox">' + list + '</div>' +
      (state.forced ? '<p class="is-warn" style="font-size:12.5px">这个版本必须装，不能跳过。</p>' : '') +
      '<p class="dim" style="font-size:12.5px;margin-top:10px">' + DM.util.esc(howText()) + '</p>';

    var foot = (state.forced ? '' :
      '<button class="btn btn--ghost" type="button" data-act="skip">不再提示这个版本</button>') +
      '<button class="btn btn--primary" type="button" data-act="install">' + actionText() + '</button>';

    var box = DM.ui.openModal({ title: '有新版本', body: body, footer: foot });
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="skip"]')) {
        skip(r.versionName); DM.ui.closeModal(); DM.ui.toast('这个版本不再提示'); return;
      }
      if (e.target.closest('[data-act="install"]')) install();
    });
  }

  function notify() {
    if (!state.latest || (!state.forced && skipped(state.latest.versionName))) return;
    DM.ui.banner('有新版本 v' + state.latest.versionName + '（当前 v' + current() + '）', {
      actionLabel: '看看',
      onAction: showNotice
    });
  }

  /* ---------------- 安装 ---------------- */

  function baseUrl() {
    return state.source || (SOURCES[0] || '');
  }

  function absolute(name) {
    if (!name) return '';
    if (/^https?:\/\//i.test(name)) return name;
    return baseUrl().replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '');
  }

  function install() {
    var r = state.latest;
    if (!r) return;

    // Android：交给原生下载 + 调系统安装器
    if (isAndroidApp() && root.AndroidApk && r.apk) {
      try {
        root.AndroidApk.install(absolute(r.apk), r.versionName);
        DM.ui.closeModal();
        DM.ui.toast('开始下载 · 下完会弹安装');
        return;
      } catch (e) { /* 落到下面的提示 */ }
    }

    // 桌面版：下载网页包，下次启动换好
    if (isDesktop() && root.pywebview && root.pywebview.api && root.pywebview.api.download_update && r.web) {
      DM.ui.toast('开始下载…');
      root.pywebview.api.download_update(absolute(r.web), r.versionName).then(function (res) {
        DM.ui.closeModal();
        DM.ui.toast((res && res.ok) ? '下载好了，下次打开冬墨就是新版' : ((res && res.error) || '下载失败'));
      }).catch(function () { DM.ui.toast('下载失败'); });
      return;
    }

    // 网页版：刷新
    if (isHosted()) { location.reload(); return; }
    if (r.web) { root.open(absolute(r.web), '_blank'); }
  }

  /* ---------------- 对外 ---------------- */

  function statusText() {
    if (state.checking) return '正在检查…';
    if (state.error) return '检查失败（' + state.error + '）';
    if (!state.manifest) return '还没检查过';
    if (state.hasUpdate) {
      return '有新版本 v' + state.latest.versionName + (state.channel === 'test' ? '（测试版）' : '');
    }
    return '已是最新';
  }

  function check(opts) {
    opts = opts || {};
    if (state.checking) return Promise.resolve(state);

    state.checking = true;
    state.error = null;
    state.channel = readChannel();

    return new Promise(function (resolve) {
      loadFeed(function (m, err, src) {
        state.checking = false;
        state.at = new Date();
        markChecked();

        if (err) {
          state.error = err;
          state.hasUpdate = false;
          state.manifest = null;
        } else {
          state.manifest = m;
          state.source = src;
          evaluate();
        }

        if (opts.manual) {
          DM.ui.toast(state.error ? '检查更新失败：' + state.error : statusText());
        } else if (!state.error && state.hasUpdate && (state.forced || !skipped(state.latest.versionName))) {
          notify();
        }

        if (opts.onDone) { try { opts.onDone(state); } catch (e) { /* 忽略 */ } }
        resolve(state);
      });
    });
  }

  function setChannel(ch) {
    state.channel = ch === 'test' ? 'test' : 'stable';
    saveChannel(state.channel);
    evaluate();
    return state.channel;
  }

  function setSources(list) {
    if (Object.prototype.toString.call(list) === '[object Array]' && list.length) {
      SOURCES.length = 0;
      list.forEach(function (x) { if (x) SOURCES.push(String(x)); });
    }
  }

  DM.update = {
    SOURCES: SOURCES,
    compareVersion: compareVersion,
    codeOf: codeOf,
    check: check,
    install: install,
    statusText: statusText,
    showNotice: showNotice,
    state: function () { return state; },
    current: current,
    currentCode: currentCode,
    channel: function () { return state.channel || readChannel(); },
    setChannel: setChannel,
    setSources: setSources,
    isHosted: isHosted,
    isDesktop: isDesktop,
    isAndroidApp: isAndroidApp,
    lastCheckAt: readCheckAt
  };

  if (typeof document !== 'undefined') {
    DM.update._loadManifest = loadManifest;
  }
})(typeof window !== 'undefined' ? window : globalThis);
