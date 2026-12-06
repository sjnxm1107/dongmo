/* 冬墨 · 桌面壳（只在 exe 里跑；网页版一个字节都不受影响）
 *
 * 由宿主（pywebview）在窗口就绪后调用 DM.shell.enable()，
 * 这里只负责：加类、填版本号、接三个窗钮、贴边缩放热区。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var enabled = false;

  function host() {
    var w = root.pywebview;
    return (w && w.api) ? w.api : null;
  }

  function call(name, arg) {
    var api = host();
    if (!api || typeof api[name] !== 'function') return Promise.resolve(false);
    try {
      var r = arg === undefined ? api[name]() : api[name](arg);
      return Promise.resolve(r);
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function setMaxed(on) {
    document.body.classList.toggle('dm-maxed', !!on);
  }

  /** 造贴近边的 8 个热区 + 右下角抓手，只在桌面壳里出现 */
  function buildResizeZones() {
    if (document.querySelector('.rz')) return;
    var edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    edges.forEach(function (edge) {
      var el = document.createElement('div');
      el.className = 'rz rz--' + edge;
      el.addEventListener('mousedown', function (e) {
        e.preventDefault();
        call('begin_resize', edge);
      });
      document.body.appendChild(el);
    });

    var grip = document.createElement('div');
    grip.className = 'grip';
    grip.innerHTML = '<svg viewBox="0 0 10 10"><path d="M9 3L3 9M9 6L6 9"/></svg>';
    document.body.appendChild(grip);
  }

  /** 拖标题栏移动窗口：交给 Windows 自己的「抓标题栏」，平滑、能贴边吸附、双击最大化 */
  function bindDrag() {
    var chrome = document.getElementById('chrome');
    if (!chrome) return;
    chrome.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (e.target.closest('.wbtn')) return;      // 窗钮上不拖
      var sel = String(document.getSelection ? document.getSelection() : '');
      if (sel) return;                             // 正在选文字时不拖
      call('start_drag');
    });
    chrome.addEventListener('dblclick', function (e) {
      if (e.target.closest('.wbtn')) return;
      call('toggle_max').then(function (state) { setMaxed(state === 'maximized'); });
    });
  }
  function bindButtons() {
    var btns = document.querySelectorAll('[data-win]');
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () {
        var act = b.dataset.win;
        if (act === 'min') call('minimize');
        else if (act === 'max') call('toggle_max').then(function (state) {
          setMaxed(state === 'maximized');
        });
        else if (act === 'close') call('close');
      });
    });
  }

  function enable() {
    if (enabled) return true;
    enabled = true;

    document.body.classList.add('dm-desktop');

    var ver = document.getElementById('chrome-ver');
    if (ver) ver.textContent = 'v' + (DM.VERSION_TEXT || '1.0.0');

    bindButtons();
    bindDrag();

    buildResizeZones();

    // 页面里的链接别把窗口带走
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('#') === 0) return;
      e.preventDefault();
    });

    return true;
  }

  DM.shell = {
    enable: enable,
    setMaxed: setMaxed,
    isDesktop: function () { return enabled; }
  };

  /** 宿主会在网页地址上打 ?shell=1，那是最可靠的信号 */
  function askedByUrl() {
    return /(^|[?&])shell=1(&|$)/.test(String(root.location && root.location.search || ''));
  }

  if (askedByUrl() || root.pywebview) {
    enable();
  } else {
    root.addEventListener('pywebviewready', enable);
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      if (root.pywebview) { clearInterval(t); enable(); }
      else if (tries > 40) { clearInterval(t); }
    }, 150);
  }
})(typeof window !== 'undefined' ? window : globalThis);