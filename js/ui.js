/* 冬墨 · 界面组件（抽屉 / 浮层 / 撤销条 / 提示 / 图标）
 * 所有皮肤相关的属性都在 app.css，这里只产结构。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};
  var U = DM.util;
  var doc = root.document;

  function node(html) {
    var t = doc.createElement('div');
    t.innerHTML = String(html).trim();
    return t.firstElementChild;
  }

  /* ---------------- 图标 ---------------- */

  var ICONS = {
    home: '<path d="M3.5 10.6 12 3.8l8.5 6.8V20a.9.9 0 0 1-.9.9h-5.2v-6.1H9.6v6.1H4.4a.9.9 0 0 1-.9-.9z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><path d="M3.5 9.6h17M8 3.2v3.4M16 3.2v3.4"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.6" cy="6.5" r="1.2"/><circle cx="4.6" cy="12" r="1.2"/><circle cx="4.6" cy="17.5" r="1.2"/>',
    dumbbell: '<path d="M6.5 8.5v7M3.6 10v4M17.5 8.5v7M20.4 10v4M6.5 12h11"/>',
    bulb: '<path d="M12 3.6a5.4 5.4 0 0 0-3 9.9v2.1h6v-2.1a5.4 5.4 0 0 0-3-9.9z"/><path d="M9.9 18.3h4.2M10.6 20.6h2.8"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M4.8 12.6 9.6 17.4 19.2 6.6"/>',
    star: '<path d="M12 4.2l2.4 5 5.5.8-4 3.9.95 5.5L12 16.8l-4.85 2.6.95-5.5-4-3.9 5.5-.8z"/>',
    'star-fill': '<path d="M12 4.2l2.4 5 5.5.8-4 3.9.95 5.5L12 16.8l-4.85 2.6.95-5.5-4-3.9 5.5-.8z" fill="currentColor"/>',
    circle: '<circle cx="12" cy="12" r="7.2"/>',
    'check-circle': '<circle cx="12" cy="12" r="7.2"/><path d="M8.6 12.2 11 14.6l4.6-4.9"/>',
    left: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    right: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
    trash: '<path d="M4.8 6.8h14.4M9.4 6.8V4.9h5.2v1.9M6.6 6.8l.9 12.4h9l.9-12.4"/>',
    edit: '<path d="M4.5 19.5h4L19 9a2 2 0 0 0-2.8-2.8L5.5 16.8z"/>',
    download: '<path d="M12 4v10M7.8 10.2 12 14.4l4.2-4.2M4.5 19.5h15"/>',
    upload: '<path d="M12 15V5M7.8 8.8 12 4.6l4.2 4.2M4.5 19.5h15"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.4V12l3.1 1.9"/>',
    pencil: '<path d="M4.5 19.5h4L19 9a2 2 0 0 0-2.8-2.8L5.5 16.8z"/>',
    'arrow-right': '<path d="M4.5 12h14M13 6.5 18.5 12 13 17.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6"/>',
    alert: '<path d="M12 4.5 21 19.5H3z"/><path d="M12 10v4M12 16.6v.1"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5V9h-4.5"/>'
  };

  function icon(name, cls) {
    var p = ICONS[name];
    if (!p) p = '';
    return '<svg class="i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  /* ---------------- 层管理 ---------------- */

  var layers = [];   // { kind, close }

  /** 清掉残留节点（快速连续开关时，动画中的旧节点会挡住新节点） */
  function purge(sel) {
    var nodes = doc.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
    }
  }

  function pushLayer(l) { layers.push(l); }
  function popLayer(l) {
    var i = layers.indexOf(l);
    if (i >= 0) layers.splice(i, 1);
  }
  function handleEsc() {
    if (!layers.length) return false;
    var top = layers[layers.length - 1];
    top.close();
    return true;
  }

  /* ---------------- 抽屉 ---------------- */

  var drawerState = null;

  function openDrawer(opts) {
    closeDrawer(true);
    purge('.drawer');
    purge('.scrim:not(.scrim--modal)');
    var scrim = node('<div class="scrim"></div>');
    var aside = node('<aside class="drawer" role="dialog" aria-modal="true"></aside>');

    var head = '<div class="drawer__head">' +
      '<h2 class="drawer__title">' + U.esc(opts.title || '') + '</h2>' +
      '<button class="icon-btn" data-act="close" aria-label="关闭">' + icon('x') + '</button>' +
      '</div>';

    aside.innerHTML = head +
      '<div class="drawer__body"></div>' +
      (opts.footer ? '<div class="drawer__foot"></div>' : '');

    var bodyEl = aside.querySelector('.drawer__body');
    if (typeof opts.body === 'string') bodyEl.innerHTML = opts.body;
    else if (opts.body) bodyEl.appendChild(opts.body);

    var footEl = aside.querySelector('.drawer__foot');
    if (footEl && opts.footer) {
      if (typeof opts.footer === 'string') footEl.innerHTML = opts.footer;
      else footEl.appendChild(opts.footer);
    }

    doc.body.appendChild(scrim);
    doc.body.appendChild(aside);

    var st = { scrim: scrim, aside: aside, onClose: opts.onClose || null };
    drawerState = st;

    var layer = { kind: 'drawer', close: function () { closeDrawer(); } };
    pushLayer(layer);
    st.layer = layer;

    scrim.addEventListener('click', function () { closeDrawer(); });
    aside.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act="close"]');
      if (t) closeDrawer();
    });

    root.requestAnimationFrame(function () {
      scrim.classList.add('is-in');
      aside.classList.add('is-in');
    });

    if (opts.onMount) opts.onMount(aside);
    return aside;
  }

  function closeDrawer(immediate) {
    var st = drawerState;
    if (!st) return;
    drawerState = null;
    popLayer(st.layer);
    if (immediate) {
      if (st.scrim.parentNode) st.scrim.parentNode.removeChild(st.scrim);
      if (st.aside.parentNode) st.aside.parentNode.removeChild(st.aside);
    } else {
      st.scrim.classList.remove('is-in');
      st.aside.classList.remove('is-in');
      setTimeout(function () {
        if (st.scrim.parentNode) st.scrim.parentNode.removeChild(st.scrim);
        if (st.aside.parentNode) st.aside.parentNode.removeChild(st.aside);
      }, 180);
    }
    if (st.onClose) { try { st.onClose(); } catch (e) { /* ignore */ } }
  }

  function drawerOpen() { return !!drawerState; }

  /* ---------------- 居中浮层 ---------------- */

  var modalState = null;

  function openModal(opts) {
    closeModal(true);
    purge('.modal');
    purge('.scrim--modal');
    var scrim = node('<div class="scrim scrim--modal"></div>');
    var box = node('<div class="modal" role="dialog" aria-modal="true"></div>');

    box.innerHTML =
      '<div class="modal__head">' +
      '<h2 class="modal__title">' + U.esc(opts.title || '') + '</h2>' +
      '<button class="icon-btn" data-act="close" aria-label="关闭">' + icon('x') + '</button>' +
      '</div>' +
      '<div class="modal__body"></div>' +
      (opts.footer ? '<div class="modal__foot"></div>' : '');

    var bodyEl = box.querySelector('.modal__body');
    if (typeof opts.body === 'string') bodyEl.innerHTML = opts.body;
    else if (opts.body) bodyEl.appendChild(opts.body);

    var footEl = box.querySelector('.modal__foot');
    if (footEl && opts.footer) {
      if (typeof opts.footer === 'string') footEl.innerHTML = opts.footer;
      else footEl.appendChild(opts.footer);
    }

    doc.body.appendChild(scrim);
    doc.body.appendChild(box);

    var st = { scrim: scrim, box: box, onClose: opts.onClose || null };
    modalState = st;
    var layer = { kind: 'modal', close: function () { closeModal(); } };
    pushLayer(layer);
    st.layer = layer;

    scrim.addEventListener('click', function () { closeModal(); });
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="close"]')) closeModal();
    });

    root.requestAnimationFrame(function () {
      scrim.classList.add('is-in');
      box.classList.add('is-in');
    });

    if (opts.onMount) opts.onMount(box);
    return box;
  }

  function closeModal(immediate) {
    var st = modalState;
    if (!st) return;
    modalState = null;
    popLayer(st.layer);
    if (immediate) {
      if (st.scrim.parentNode) st.scrim.parentNode.removeChild(st.scrim);
      if (st.box.parentNode) st.box.parentNode.removeChild(st.box);
    } else {
      st.scrim.classList.remove('is-in');
      st.box.classList.remove('is-in');
      setTimeout(function () {
        if (st.scrim.parentNode) st.scrim.parentNode.removeChild(st.scrim);
        if (st.box.parentNode) st.box.parentNode.removeChild(st.box);
      }, 160);
    }
    if (st.onClose) { try { st.onClose(); } catch (e) { /* ignore */ } }
  }

  function modalOpen() { return !!modalState; }

  /* ---------------- 提示条 / 撤销 ---------------- */

  var toastTimer = null;

  function toast(msg, ms) {
    var host = doc.getElementById('toast-root');
    if (!host) return;
    host.innerHTML = '';
    var t = node('<div class="toast">' + U.esc(msg) + '</div>');
    host.appendChild(t);
    root.requestAnimationFrame(function () { t.classList.add('is-in'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('is-in');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 200);
    }, ms || 2600);
  }

  var undoState = null;

  function undo(msg, onUndo, onExpire) {
    clearUndo();
    var host = doc.getElementById('undo-root');
    if (!host) return;
    var bar = node('<div class="undo-bar">' +
      '<span class="undo-bar__text">' + U.esc(msg) + '</span>' +
      '<button class="undo-bar__btn" data-act="undo">撤销</button>' +
      '</div>');
    host.appendChild(bar);
    root.requestAnimationFrame(function () { bar.classList.add('is-in'); });

    var timer = setTimeout(function () {
      closeUndoBox();
      if (onExpire) { try { onExpire(); } catch (e) { /* ignore */ } }
    }, 5000);

    bar.addEventListener('click', function (e) {
      if (!e.target.closest('[data-act="undo"]')) return;
      clearTimeout(timer);
      closeUndoBox();
      if (onUndo) { try { onUndo(); } catch (err) { /* ignore */ } }
    });

    undoState = { bar: bar, timer: timer };
  }

  function closeUndoBox() {
    if (!undoState) return;
    var bar = undoState.bar;
    undoState = null;
    bar.classList.remove('is-in');
    setTimeout(function () { if (bar.parentNode) bar.parentNode.removeChild(bar); }, 180);
  }

  function clearUndo() {
    if (undoState) {
      clearTimeout(undoState.timer);
      if (undoState.bar.parentNode) undoState.bar.parentNode.removeChild(undoState.bar);
      undoState = null;
    }
  }

  /* ---------------- 右下角固定按钮 ----------------
   * 不能放在 .page 里面：.page 带着切页动画的 transform，
   * 会把 position:fixed 的参照系变成 .page 自己（内容短时按钮就浮在半腰）。
   * 所以统一挂在 body 下的 #fab-root，由 app.js 把点击转给当前页的 onFab()。
   */

  function fab(html) {
    var host = doc.getElementById('fab-root');
    if (!host) return;
    host.innerHTML = html || '';
  }

  /* ---------------- 顶部横幅 ---------------- */

  function banner(text, opts) {
    var host = doc.getElementById('banner-root');
    if (!host) return;
    host.innerHTML = '';
    opts = opts || {};
    var b = node('<div class="banner">' +
      '<span class="banner__icon">' + icon('alert') + '</span>' +
      '<span class="banner__text">' + U.esc(text) + '</span>' +
      (opts.actionLabel ? '<button class="banner__btn" data-act="action">' + U.esc(opts.actionLabel) + '</button>' : '') +
      '<button class="banner__close" data-act="close" aria-label="关闭">' + icon('x') + '</button>' +
      '</div>');
    host.appendChild(b);
    b.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="action"]') && opts.onAction) opts.onAction();
      if (e.target.closest('[data-act="close"]')) hideBanner();
    });
  }

  function hideBanner() {
    var host = doc.getElementById('banner-root');
    if (host) host.innerHTML = '';
  }

  /* ---------------- 确认 ---------------- */

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var settled = false;
      function done(v) {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(v);
      }
      var foot = '<button class="btn btn--ghost" data-act="no">取消</button>' +
        '<button class="btn ' + (opts.danger ? 'btn--danger' : 'btn--primary') + '" data-act="yes">' +
        U.esc(opts.okText || '确定') + '</button>';
      var box = openModal({
        title: opts.title || '确认',
        body: '<p class="modal__text">' + U.esc(opts.text || '') + '</p>',
        footer: foot,
        onClose: function () { if (!settled) { settled = true; resolve(false); } }
      });
      box.addEventListener('click', function (e) {
        if (e.target.closest('[data-act="no"]')) done(false);
        if (e.target.closest('[data-act="yes"]')) done(true);
      });
    });
  }

  DM.ui = {
    icon: icon,
    node: node,
    /** 重播一次「上滑淡入」（切页 / 切 tab 用） */
    replayIn: function (el) {
      if (!el) return;
      el.classList.remove('page-in');
      void el.offsetWidth;        // 强制重排，让同一个动画能重复播放
      el.classList.add('page-in');
    },

    /** 今天的事全做完了：中央卡片 + 纸屑 */
    celebrate: function () {
      var old = document.getElementById('dm-celebrate');
      if (old) old.remove();

      var wrap = document.createElement('div');
      wrap.id = 'dm-celebrate';
      wrap.className = 'celebrate';

      var colors = ['#7A98B4', '#C9A227', '#D96C6C', '#6BA57C', '#8E7CC3', '#E0A76A'];
      var bits = '';
      for (var i = 0; i < 28; i++) {
        bits += '<i class="celebrate__bit" style="' +
          'left:' + Math.round(Math.random() * 100) + '%;' +
          'background:' + colors[i % colors.length] + ';' +
          'animation-delay:' + (Math.random() * 0.6).toFixed(2) + 's;' +
          'animation-duration:' + (1.2 + Math.random() * 0.8).toFixed(2) + 's"></i>';
      }

      wrap.innerHTML = bits +
        '<div class="celebrate__card">' +
        '<div class="celebrate__title">今天的都做完了</div>' +
        '<div class="celebrate__sub">辛苦了，去歇会儿</div>' +
        '</div>';

      document.body.appendChild(wrap);

      setTimeout(function () {
        wrap.classList.add('is-out');
        setTimeout(function () { if (wrap.parentNode) wrap.remove(); }, 400);
      }, 2400);
    },

    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    drawerOpen: drawerOpen,
    openModal: openModal,
    closeModal: closeModal,
    modalOpen: modalOpen,
    toast: toast,
    undo: undo,
    clearUndo: clearUndo,
    fab: fab,
    banner: banner,
    hideBanner: hideBanner,
    confirm: confirmDialog,
    handleEsc: handleEsc
  };
})(window);
