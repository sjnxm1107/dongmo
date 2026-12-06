/* 冬墨 · 云同步
 *
 * 存储：Netlify Function（/.netlify/functions/sync）+ Netlify Blobs，一份 JSON。
 * 身份：一个自用口令，两端填同一个就能互相同步；服务端只存 sha256(口令)。
 * 冲突：整份覆盖，谁后改谁赢；覆盖前会问一次。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};
  var U = DM.util;

  var ENDPOINT = 'https://dongmo-app.netlify.app/.netlify/functions/sync';
  var KEY = 'dongmo:sync';
  var PUSH_DELAY = 2500;
  var TIMEOUT = 15000;

  var SECTIONS = ['settings', 'courses', 'plans', 'fitness', 'body', 'ideas', 'exams'];

  var applying = false;     // 正在把云端数据写进本地，期间不要反推
  var pushTimer = null;
  var dirtyAt = '';         // 本地最后一次改动时间（用来和云端比新旧）

  /* ---------------- 配置 ---------------- */

  function cfg() {
    try {
      var raw = localStorage.getItem(KEY);
      var o = raw ? JSON.parse(raw) : {};
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return {}; }
  }

  function saveCfg(o) {
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 忽略 */ }
  }

  function mode() { return cfg().mode === 'lan' ? 'lan' : 'cloud'; }

  /** 是不是跑在 Android 的 App 里（那时 localhost 指的是手机自己，不能当默认值） */
  function isAndroidApp() {
    var ua = String((root.navigator && root.navigator.userAgent) || '');
    return /Android/i.test(ua) && /^file:$/.test(String(root.location && root.location.protocol || ''));
  }

  /** 局域网模式下的接口地址：优先用手填的，其次当前页面的同源地址，最后本机 8899 */
  function lanEndpoint() {
    var c = cfg();
    if (c.lanUrl) return String(c.lanUrl).replace(/\/+$/, '') + '/api/data';
    var host = String((root.location && root.location.hostname) || '');
    if (root.location && /^https?:$/.test(root.location.protocol)) {
      // 电脑端页面是 exe 自己托管的（127.0.0.1:8712），同步服务在 8899
      if (host === '127.0.0.1' || host === 'localhost') return 'http://localhost:8899/api/data';
      return root.location.origin + '/api/data';
    }
    // 手机 App 里必须手填电脑的地址——填了 localhost 只会连到手机自己
    if (isAndroidApp()) return '';
    return 'http://localhost:8899/api/data';
  }

  /** 只显示主机名和端口，方便在设置里一眼看出连的是哪儿 */
  function endpointLabel() {
    var ep = endpoint();
    if (!ep) return '还没填地址';
    var m = /^https?:\/\/([^/]+)/.exec(ep);
    return m ? m[1] : ep;
  }

  function endpoint() { return mode() === 'lan' ? lanEndpoint() : ENDPOINT; }

  function ready() {
    var c = cfg();
    if (!c.on) return false;
    if (c.mode === 'lan') return !!lanEndpoint();
    return !!(c.token && c.token.length >= 12);
  }

  function configure(opts) {
    var c = cfg();
    if (opts.token !== undefined) c.token = String(opts.token || '').trim();
    if (opts.on !== undefined) c.on = !!opts.on;
    if (opts.mode !== undefined) c.mode = opts.mode === 'lan' ? 'lan' : 'cloud';
    if (opts.lanUrl !== undefined) c.lanUrl = String(opts.lanUrl || '').trim();
    saveCfg(c);
    return c;
  }

  function statusText() {
    var c = cfg();
    if (c.mode === 'lan') {
      var label = endpointLabel();
      if (!label || label === '还没填地址') return '局域网：还没填电脑地址';
      if (!c.on) return '局域网：关着（' + label + '）';
      return '局域网 ' + label + ' · ' + (c.lastAt
        ? '上次同步 ' + (U.fmtWhen ? U.fmtWhen(c.lastAt) : c.lastAt)
        : '还没同步过');
    }
    if (!c.token) return '还没填口令';
    if (!c.on) return '已关闭';
    if (!c.lastAt) return '还没同步过';
    return '上次同步 ' + (U.fmtWhen ? U.fmtWhen(c.lastAt) : c.lastAt);
  }

  /* ---------------- 网络 ---------------- */

  function call(method, body) {
    var c = cfg();
    var opt = { method: method, headers: {}, cache: 'no-store' };
    if (mode() === 'cloud' && c.token) opt.headers.Authorization = 'Bearer ' + c.token;
    if (body) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }

    var ctrl = root.AbortController ? new root.AbortController() : null;
    if (ctrl) opt.signal = ctrl.signal;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT);

    return fetch(endpoint(), opt).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) { j = null; }
        return { status: res.status, json: j };
      });
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  /** 数一下一份数据里一共有多少条记录（课程/计划/身体/拾念/考试/打卡） */
  function totalOf(data) {
    if (!data || typeof data !== 'object') return 0;
    var n = 0;
    ['courses', 'plans', 'body', 'ideas', 'exams'].forEach(function (k) {
      if (Object.prototype.toString.call(data[k]) === '[object Array]') n += data[k].length;
    });
    var f = data.fitness || {};
    if (Object.prototype.toString.call(f.logs) === '[object Array]') n += f.logs.length;
    return n;
  }

  function localTotal() {
    var data = {};
    SECTIONS.forEach(function (k) { data[k] = DM.store.get(k); });
    return totalOf(data);
  }
  /** 失败时把「连不上哪个地址、可能是什么原因」说清楚，别只丢一句 Failed to fetch */
  function failText(e) {
    var host = endpointLabel();
    var msg = String((e && e.message) || e || '');
    if (/Failed to fetch|NetworkError|Load failed|abort/i.test(msg)) {
      return '连不上 ' + host + '。检查：电脑上开了「局域网同步」吗？手机和电脑在同一个 WiFi 吗？地址填对了吗？';
    }
    return '同步失败：' + msg;
  }
  function snapshot() {
    var data = {};
    SECTIONS.forEach(function (k) { data[k] = DM.store.get(k); });
    return { version: DM.VERSION_TEXT || '0', updatedAt: U.nowIso(), data: data };
  }

  /* ---------------- 推 / 拉 ---------------- */

  function push(silent) {
    if (!ready()) {
      if (!silent) DM.ui.toast('先填口令并打开同步');
      return Promise.resolve(false);
    }
    // 先拉一次、把云端有而本机没有的合进来，再整份推上去。
    // 否则一台新设备（只有种子数据）一保存就把云端的身体数据之类全冲掉了。
    return call('GET').then(function (res) {
      if (res.status === 200 && res.json && res.json.data) {
        try { DM.store.mergeData(res.json.data); } catch (e) { /* 合并不了就直接推 */ }
      }
    }).then(function () {
      return call('PUT', snapshot());
    }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok) {
        var c = cfg();
        c.lastAt = U.nowIso();
        c.lastSaved = res.json.savedAt || c.lastAt;
        saveCfg(c);
        if (!silent) DM.ui.toast('已推到云端');
        return true;
      }
      throw new Error((res.json && res.json.error) || ('HTTP ' + res.status));
    }).catch(function (e) {
      if (!silent) DM.ui.toast(failText(e));
      return false;
    });
  }

  function applyRemote(remote) {
    var data = remote && remote.data;
    if (!data || typeof data !== 'object') return false;

    applying = true;
    try {
      DM.store.applyAll(data);
    } catch (e) {
      applying = false;
      DM.ui.toast('云端数据读不出来：' + ((e && e.name) || e));
      return false;
    }
    var c = cfg();
    c.lastSaved = remote.savedAt || U.nowIso();
    c.lastAt = U.nowIso();
    saveCfg(c);
    applying = false;
    dirtyAt = '';

    DM.ui.toast('已用云端数据覆盖，正在刷新');
    setTimeout(function () { location.reload(); }, 700);
    return true;
  }

  function askApply(remote) {
    var when = remote.savedAt ? String(remote.savedAt).slice(5, 16).replace('T', ' ') : '';
    return DM.ui.confirm({
      title: '云端有更新的数据',
      text: '云端的版本更新（' + when + '），这台也有改动。要用云端的覆盖这台吗？取消的话，把这台的推上去。',
      okText: '用云端的'
    }).then(function (ok) {
      if (ok) applyRemote(remote);
      else push(false);
      return ok;
    });
  }

  /**
   * 两端都改过时的默认动作：把云端多出来的按 id 补进来（不覆盖本地），
   * 然后整份推回去，让另一端也补齐。不弹窗。
   */
  function autoMerge(remote) {
    var data = remote && remote.data;
    if (!data) return false;
    var added;
    try {
      added = DM.store.mergeData(data);
    } catch (e) {
      return false;
    }
    var total = added.courses + added.plans + added.body + added.ideas + added.exams + added.logs + added.weekPlan;
    if (total) {
      DM.ui.toast('已自动合并 ' + total + ' 条');
    }
    // 合并完把本机这份推回去，两端就一致了
    return push(true).then(function () { return true; });
  }

  /** manual=true 时是用户点的按钮，会把"没有更新"也说出来 */
  function pull(manual) {
    if (!ready()) {
      if (manual) DM.ui.toast('先填口令并打开同步');
      return Promise.resolve(false);
    }
    return call('GET').then(function (res) {
      if (res.status === 404) {
        if (manual) DM.ui.toast('云端还没有数据，点「推到云端」先传一份');
        return false;
      }
      if (res.status !== 200 || !res.json) {
        throw new Error((res.json && res.json.error) || ('HTTP ' + res.status));
      }
      return res.json;
    }).then(function (remote) {
      if (!remote) return false;

      // 云端比本机还少（常见于另一台刚装、只有初始数据），别拿它覆盖本机；
      // 直接把两边合并后推上去，让云端补齐。
      var mine = localTotal();
      if (mine > 0 && totalOf(remote.data) < mine) {
        if (manual) DM.ui.toast('云端比本机少，已合并后推上去');
        return autoMerge(remote);
      }

      var c = cfg();
      var remoteAt = String(remote.savedAt || remote.updatedAt || '');
      var lastSaved = String(c.lastSaved || '');
      var localDirty = String(dirtyAt || '');

      // 云端没有更新过（我们上次推的就是它）
      if (remoteAt && remoteAt === lastSaved) {
        if (manual) DM.ui.toast('已是最新');
        // 本地还有没推上去的改动，顺手补推
        if (localDirty && localDirty > lastSaved) push(true);
        return false;
      }

      // 云端更新了
      if (remoteAt > (localDirty || lastSaved)) {
        if (!localDirty) return applyRemote(remote);     // 本地没改，直接吃
        return autoMerge(remote);                         // 两边都改过：自动合并，不打扰
      }

      // 本地更新，推上去
      if (localDirty) {
        push(manual ? false : true);
        return false;
      }
      if (manual) DM.ui.toast('已是最新');
      return false;
    }).catch(function (e) {
      if (manual) DM.ui.toast(failText(e));
      return false;
    });
  }

  /* ---------------- 自动推 ---------------- */

  function schedulePush() {
    if (!ready() || applying) return;
    dirtyAt = U.nowIso();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { push(true); }, PUSH_DELAY);
  }

  // 挂到 store.save 上：任何一次落地都排一次推送
  var rawSave = DM.store.save;
  DM.store.save = function (name) {
    var out = rawSave(name);
    try { schedulePush(); } catch (e) { /* 同步绝不能挡住保存 */ }
    return out;
  };

  /* ---------------- 启动 ---------------- */

  /**
   * 打开软件时自动接上：桌面版默认走「本机 8899」，配过就别动用户的设置。
   */
  function autoStart() {
    var c = cfg();
    if (!c.mode && DM.shell && DM.shell.isDesktop && DM.shell.isDesktop()) {
      configure({ mode: 'lan', on: true });
    }
    if (ready()) start();
  }

  function start() {
    if (!ready()) return;
    pull(false);
    // 隔一会儿再拉一次：手机切后台回来、或者别的设备刚推过
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && ready()) pull(false);
    });
    setInterval(function () {
      if (!document.hidden && ready()) pull(false);
    }, 120000);
  }

  DM.sync = {
    ENDPOINT: ENDPOINT,
    endpoint: endpoint,
    endpointLabel: endpointLabel,
    mode: mode,
    ready: ready,
    configure: configure,
    statusText: statusText,
    push: push,
    pull: pull,
    start: start,
    autoStart: autoStart,
    _cfg: cfg,
    _markDirty: function () { dirtyAt = U.nowIso(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
