/* 冬墨 · 更新检查
 * 只在启动后悄悄问一句「有没有新版本」，失败就当没这回事。
 * 更新源是 Netlify 上的 version.js：用 <script> 加载，file:// 下也不受 CORS 限制。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var FEED = 'https://dongmo-app.netlify.app/version.js';
  var SITE = 'https://dongmo-app.netlify.app/';
  var SKIP_KEY = 'dongmo:skipVersion';
  var CHECK_KEY = 'dongmo:lastCheckAt';
  var TIMEOUT = 9000;

  var state = {
    checking: false,
    remote: null,      // 远端那份清单
    error: null,       // '连不上' / '超时' / '内容不对'
    at: null,          // 上次检查时间
    hasUpdate: false
  };

  function current() { return DM.VERSION_TEXT || '0.0.0'; }

  function isHosted() { return root.location && root.location.protocol !== 'file:'; }

  /* ---------------- 版本号比较 ---------------- */

  function parts(v) {
    return String(v == null ? '' : v).split('.').map(function (x) {
      var n = parseInt(x, 10);
      return isFinite(n) ? n : 0;
    });
  }

  /** a 比 b 新返回 1，旧返回 -1，一样返回 0 */
  function compareVersion(a, b) {
    var A = parts(a), B = parts(b);
    var n = Math.max(A.length, B.length);
    for (var i = 0; i < n; i++) {
      var x = A[i] || 0, y = B[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }

  /* ---------------- 读远端清单 ---------------- */

  function loadFeed(done) {
    var s = document.createElement('script');
    var settled = false;
    var timer = null;

    function cleanup() {
      clearTimeout(timer);
      if (s.parentNode) s.parentNode.removeChild(s);
    }
    function finish(remote, err) {
      if (settled) return;
      settled = true;
      cleanup();
      done(remote, err);
    }

    timer = setTimeout(function () { finish(null, '超时'); }, TIMEOUT);
    s.onload = function () {
      var rv = DM.remoteVersion;
      finish(rv && rv.version ? rv : null, rv && rv.version ? null : '内容不对');
    };
    s.onerror = function () { finish(null, '连不上'); };
    s.src = FEED + '?t=' + Date.now();
    document.head.appendChild(s);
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

  /** 本地版和线上版的更新方式不一样，文案要分开 */
  function howText() {
    if (isHosted()) return '你现在用的是线上版：刷新一下页面就是最新。';
    return '你现在用的是电脑上的本地版：关掉这个页面，双击桌面上的「冬墨」图标，它会把新版本换好再打开。数据不受影响。';
  }

  function showNotice() {
    var r = state.remote;
    if (!r) return;

    var notes = (r.notes || []).slice(0, 8);
    var list = notes.length
      ? '<ul class="updlist">' + notes.map(function (x) { return '<li>' + DM.util.esc(x) + '</li>'; }).join('') + '</ul>'
      : '<p class="dim">这次没写更新说明。</p>';

    var body = '<p class="modal__text">' +
      '<b>冬墨 v' + DM.util.esc(r.version) + '</b>' +
      (r.date ? ' · ' + DM.util.esc(r.date) : '') +
      '（当前 v' + DM.util.esc(current()) + '）</p>' +
      '<div class="updbox">' + list + '</div>' +
      '<p class="dim" style="font-size:12.5px;margin-top:10px">' + DM.util.esc(howText()) + '</p>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="skip">不再提示这个版本</button>' +
      '<button class="btn btn--primary" type="button" data-act="ok">知道了</button>';

    var box = DM.ui.openModal({ title: '有新版本', body: body, footer: foot });
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="skip"]')) { skip(r.version); DM.ui.closeModal(); DM.ui.toast('这个版本不再提示'); return; }
      if (e.target.closest('[data-act="ok"]')) DM.ui.closeModal();
    });
  }

  function notify() {
    var r = state.remote;
    if (!r || skipped(r.version)) return;
    DM.ui.banner('有新版本 v' + r.version + '（当前 v' + current() + '）', {
      actionLabel: '看看',
      onAction: showNotice
    });
  }

  /* ---------------- 对外 ---------------- */

  function statusText() {
    if (state.checking) return '正在检查…';
    if (state.error) return '检查失败（' + state.error + '）';
    if (!state.remote) return '还没检查过';
    if (state.hasUpdate) return '有新版本 v' + state.remote.version;
    return '已是最新';
  }

  /**
   * 问一次远端有没有新版本。
   * opts.notify  默认 true：自动检查时弹横幅
   * opts.manual  手动点击：最后给一条 toast
   */
  function check(opts) {
    opts = opts || {};
    if (state.checking) return Promise.resolve(state);

    state.checking = true;
    DM.remoteVersion = null;      // 别读到上次的残留

    return new Promise(function (resolve) {
      loadFeed(function (remote, err) {
        state.checking = false;
        state.at = new Date();
        markChecked();

        if (err) {
          state.error = err;
          state.hasUpdate = false;
        } else {
          state.error = null;
          state.remote = remote;
          state.hasUpdate = compareVersion(remote.version, current()) > 0;
        }

        if (opts.manual) {
          DM.ui.toast(state.error ? '检查更新失败：' + state.error : statusText());
        } else if (!state.error && state.hasUpdate && opts.notify !== false) {
          notify();
        }

        if (opts.onDone) { try { opts.onDone(state); } catch (e) { /* 忽略 */ } }
        resolve(state);
      });
    });
  }

  DM.update = {
    FEED: FEED,
    SITE: SITE,
    compareVersion: compareVersion,
    check: check,
    statusText: statusText,
    showNotice: showNotice,
    state: function () { return state; },
    current: current,
    isHosted: isHosted,
    lastCheckAt: readCheckAt
  };

  /* 供测试用：Node 里没有 document，不执行下面这段 */
  if (typeof document !== 'undefined') {
    DM.update._loadFeed = loadFeed;
  }
})(typeof window !== 'undefined' ? window : globalThis);
