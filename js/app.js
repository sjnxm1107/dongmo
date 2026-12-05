/* 冬墨 · 应用入口：导航、路由、快捷键、跨零点 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;

  var PAGES = [
    { key: 'home', label: '首页', icon: 'home' },
    { key: 'courses', label: '课程表', icon: 'calendar' },
    { key: 'today', label: '我的计划', icon: 'list' },
    { key: 'fitness', label: '健身', icon: 'dumbbell' },
    { key: 'ideas', label: '拾念', icon: 'bulb' }
  ];

  var current = null;

  function pageEl(key) {
    return document.querySelector('.page[data-page="' + key + '"]');
  }

  function buildNav() {
    var list = document.getElementById('nav-list');
    list.innerHTML = '';
    PAGES.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav__item';
      b.dataset.page = p.key;
      b.innerHTML = '<span class="nav__icon">' + DM.ui.icon(p.icon) + '</span>' +
        '<span class="nav__text">' + p.label + '</span>';
      b.addEventListener('click', function () { go(p.key); });
      list.appendChild(b);
    });
  }

  function go(key) {
    if (location.hash !== '#/' + key) history.replaceState(null, '', '#/' + key);
    show(key);
  }

  function currentFromHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    for (var i = 0; i < PAGES.length; i++) if (PAGES[i].key === h) return h;
    return 'home';
  }

  function show(key) {
    if (current === key) { renderCurrent(); return; }
    if (current && DM.page[current] && DM.page[current].unmount) DM.page[current].unmount();
    current = key;

    var items = document.querySelectorAll('.nav__item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('is-active', items[i].dataset.page === key);
    }
    var pages = document.querySelectorAll('.page');
    for (var j = 0; j < pages.length; j++) {
      pages[j].classList.toggle('is-active', pages[j].dataset.page === key);
    }

    var el = pageEl(key);
    if (DM.page[key] && DM.page[key].mount) DM.page[key].mount(el);
    renderCurrent();

    // 切页动画：内容上滑淡入
    if (el) {
      el.classList.remove('page-in');
      void el.offsetWidth;        // 强制重排，让同一个动画能重复播放
      el.classList.add('page-in');
    }

    var c = document.getElementById('content');
    if (c) c.scrollTop = 0;
  }

  function renderCurrent() {
    if (!current) return;
    var p = DM.page[current];
    if (p && p.render) p.render();
  }

  function onKey(e) {
    var t = e.target;
    var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

    if (e.key === 'Escape') {
      if (DM.ui.handleEsc()) { e.preventDefault(); return; }
      // 输入框里也交给页面处理（比如清空输入框）
      if (DM.page[current] && DM.page[current].onEsc) {
        if (DM.page[current].onEsc()) e.preventDefault();
      }
      return;
    }

    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    var idx = ['1', '2', '3', '4', '5'].indexOf(e.key);
    if (idx >= 0) { e.preventDefault(); go(PAGES[idx].key); }
  }

  var lastDay = null;

  /** 返回 true 表示检测到换天并已刷新 */
  function tick(forcedDay) {
    var d = forcedDay || U.todayStr();
    if (!lastDay) { lastDay = d; return false; }
    if (d === lastDay) return false;
    lastDay = d;
    try {
      if (DM.rollover) DM.rollover();
    } catch (err) { /* 结转失败不阻塞界面 */ }
    renderCurrent();
    return true;
  }

  function boot() {
    // 存储写失败时统一提示，不让数据静默丢掉
    var rawSave = DM.store.save;
    DM.store.save = function (name) {
      try {
        return rawSave(name);
      } catch (e) {
        DM.ui.banner('数据没存上，请立刻导出备份', {
          actionLabel: '导出',
          onAction: function () { if (DM.exportBackup) DM.exportBackup(); }
        });
        throw e;
      }
    };

    try {
      DM.store.init();
    } catch (e) {
      DM.ui.banner('数据读取失败：' + ((e && e.name) || e));
    }

    try {
      DM.store.takeSnapshotIfNeeded();
    } catch (e) { /* 快照失败不影响启动 */ }

    try {
      if (DM.rollover) DM.rollover();
    } catch (e) { /* 同上 */ }

    buildNav();

    window.addEventListener('hashchange', function () { show(currentFromHash()); });
    document.addEventListener('keydown', onKey);

    var btn = document.getElementById('btn-settings');
    if (btn) btn.addEventListener('click', function () { if (DM.openSettings) DM.openSettings(); });

    lastDay = U.todayStr();
    setInterval(tick, 60000);

    show(currentFromHash());
    if (!location.hash) history.replaceState(null, '', '#/home');
  }

  DM.go = go;
  DM.renderCurrent = renderCurrent;
  DM.PAGES = PAGES;
  DM._tick = tick;      // 供自检使用

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
