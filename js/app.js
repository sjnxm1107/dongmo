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
    var prev = current;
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

    // 切页动画：内容上滑淡入；手机端改成从切换方向滑进来
    if (el) {
      el.classList.remove('page-in', 'page-in-left', 'page-in-right');
      void el.offsetWidth;        // 强制重排，让同一个动画能重复播放
      el.classList.add('page-in');
      if (prev && prev !== key && isNarrow()) {
        var pi = pageIndex(prev), ni = pageIndex(key);
        if (pi >= 0 && ni >= 0 && pi !== ni) {
          el.classList.add(ni > pi ? 'page-in-right' : 'page-in-left');
        }
      }
    }

    var c = document.getElementById('content');
    if (c) c.scrollTop = 0;

    movePill(!!prev);
  }

  function pageIndex(key) {
    for (var i = 0; i < PAGES.length; i++) if (PAGES[i].key === key) return i;
    return -1;
  }

  function isNarrow() {
    return root.matchMedia ? root.matchMedia('(max-width: 700px)').matches : false;
  }

  /**
   * 手机端底栏那盏「高亮灯」：挪到当前页的图标位置。
   * 电脑端没有这盏灯（.nav__pill 在桌面样式里是 display:none）。
   */
  function movePill(animate) {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var pill = nav.querySelector('.nav__pill');
    var act = nav.querySelector('.nav__item.is-active');
    if (!pill || !act) return;
    if (!isNarrow()) return;

    var nr = nav.getBoundingClientRect();
    var ar = act.getBoundingClientRect();
    var cs = root.getComputedStyle(nav);
    var base = nr.left + (parseFloat(cs.borderLeftWidth) || 0);

    if (!animate) pill.style.transition = 'none';
    pill.style.width = Math.round(ar.width) + 'px';
    pill.style.transform = 'translateX(' + Math.round(ar.left - base) + 'px)';
    if (!animate) {
      void pill.offsetWidth;
      pill.style.transition = '';
    }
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

  var THEME_KEY = 'dongmo:theme';
  var THEMES = ['paper', 'yunxi', 'celadon', 'midnight', 'amber'];

  /** 换皮：纸墨是默认，其余四套在 css 里覆盖变量 */
  function applyTheme(name) {
    var t = (THEMES.indexOf(name) >= 0 && name !== 'paper') ? name : '';
    try {
      if (t) document.documentElement.setAttribute('data-theme', t);
      else document.documentElement.removeAttribute('data-theme');
    } catch (e) { /* 无所谓 */ }
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* 无所谓 */ }
    return t || 'paper';
  }

  function currentTheme() {
    try {
      var v = document.documentElement.getAttribute('data-theme');
      return THEMES.indexOf(v) >= 0 ? v : 'paper';
    } catch (e) { return 'paper'; }
  }

  function boot() {
    // 主题要在第一屏之前定下来，否则会闪一下
    try { applyTheme(localStorage.getItem(THEME_KEY) || ''); } catch (e) { /* 忽略 */ }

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

    // 老数据里同一条课存了两遍的话，init 时已经理过，这里说一声（不弹窗）
    try {
      var dupN = DM.store.takeDedupeNotice();
      if (dupN) {
        setTimeout(function () { DM.ui.toast('整理了 ' + dupN + ' 条重复课程'); }, 1500);
      }
    } catch (e) { /* 提示不出来不影响启动 */ }

    try {
      if (DM.rollover) DM.rollover();
    } catch (e) { /* 同上 */ }

    buildNav();

    window.addEventListener('hashchange', function () { show(currentFromHash()); });
    document.addEventListener('keydown', onKey);

    // 设置入口有两个：桌面端在左栏底部，手机端在顶栏右上角
    ['btn-settings', 'btn-settings-top'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', function () { if (DM.openSettings) DM.openSettings(); });
    });

    // 右下角按钮挂在 body 上（不在 .page 里），点击转给当前页
    var fabRoot = document.getElementById('fab-root');
    if (fabRoot) {
      fabRoot.addEventListener('click', function (e) {
        var el = e.target.closest('[data-act]');
        if (!el) return;
        var p = DM.page[current];
        if (p && p.onFab) p.onFab(el.dataset.act);
      });
    }

    lastDay = U.todayStr();
    setInterval(tick, 60000);

    // 窗口宽度变了：底栏那盏灯要重新对位；跨过 700px 还得重画（课程表手机端是另一套）
    var wasNarrow = isNarrow();
    function onResize() {
      movePill(false);
      var now = isNarrow();
      if (now !== wasNarrow) {
        wasNarrow = now;
        renderCurrent();
      }
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () { setTimeout(onResize, 120); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) movePill(false);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { movePill(false); });
    }

    show(currentFromHash());
    if (!location.hash) history.replaceState(null, '', '#/home');

    // 线上版第一次打开（本地没数据）：提醒一次可以把旧数据搬过来
    var firstVisit = false;
    if (DM.update && DM.update.isHosted() && !hasAnyData()) {
      firstVisit = true;
      DM.ui.banner('第一次在这个地址打开。旧数据搬过来：设置 → 导入', {
        actionLabel: '去设置',
        onAction: function () { if (DM.openSettings) DM.openSettings(); }
      });
    }

    // 更新检查：晚一点问，问不到就当没这回事，绝不挡着打开
    if (DM.update) {
      setTimeout(function () { DM.update.check({ notify: !firstVisit }); }, 2200);
    }

    // 云同步：开了才跑，失败也不影响打开
    if (DM.sync) {
      setTimeout(function () { (DM.sync.autoStart || DM.sync.start).call(DM.sync); }, 120);
    }

    // 免费站会塞一个「Powered by Netlify」角标，正好压住底栏，摘掉
    stripBadge();
    setTimeout(stripBadge, 600);
    setTimeout(stripBadge, 2000);
    try {
      new MutationObserver(stripBadge).observe(document.body, { childList: true });
    } catch (e) { /* 不支持就算了，有 CSS 兜着 */ }
  }

  /** 摘掉 Netlify 的「Powered by Netlify」角标（只认它那几个特征，不动正文） */
  function stripBadge() {
    var sel = '#nl-badge-frame, #nl-hud-frame, #netlify-badge, ' +
      '[class*="netlify-badge"], iframe[src*="netlify.com"], script[src*="/.netlify/scripts/hud"]';
    var nodes = document.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.parentNode) n.parentNode.removeChild(n);
    }
  }

  /** 这个地址下有没有自己的数据（用来判断是不是第一次来） */
  function hasAnyData() {
    try {
      var f = DM.store.get('fitness') || {};
      return DM.store.get('plans').length > 0 ||
        (f.logs || []).length > 0 ||
        DM.store.get('body').length > 0 ||
        DM.store.get('ideas').length > 0;
    } catch (e) {
      return true;   // 读不出来就别提示，免得吓人
    }
  }

  DM.go = go;
  DM.renderCurrent = renderCurrent;
  DM.PAGES = PAGES;
  DM.applyTheme = applyTheme;
  DM.currentTheme = currentTheme;
  DM._tick = tick;      // 供自检使用

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
