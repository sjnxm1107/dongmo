/* 冬墨 · 今日计划
 * 两个 tab：今天 / 长期。
 * 计划可以带日期（今天或未来）、也可以没有日期（长期）；带进度的点一下 +1。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var tab = 'today';          // 'today' | 'long'
  var editingId = null;
  var commitTimer = null;

  function plans() { return DM.store.get('plans'); }
  function todayList() { return DM.logic.plansOn(plans(), U.todayStr()); }
  function longList() { return DM.logic.longPlans(plans()); }
  function futureList() { return DM.logic.futurePlans(plans(), U.todayStr()); }

  function findPlan(id) {
    var list = plans();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------------- 模板 ---------------- */

  function tplTabs() {
    return '<div class="tabs">' +
      '<button type="button" class="tab' + (tab === 'today' ? ' is-active' : '') +
      '" data-tab="today">今天</button>' +
      '<button type="button" class="tab' + (tab === 'long' ? ' is-active' : '') +
      '" data-tab="long">长期</button>' +
      '</div>';
  }

  function tplHead(list) {
    if (tab === 'long') {
      var all = longList();
      var cur = 0, total = 0;
      all.forEach(function (p) {
        if (p.target && p.target.total > 0) { cur += p.target.cur; total += p.target.total; }
      });
      var pct = total ? Math.round(cur / total * 100) : 0;
      var C = 2 * Math.PI * 52;

      return '<div class="page__head">' +
        '<h1 class="page__title">我的计划</h1>' +
        '<span class="page__sub">长期 · 没有日期的，一直挂着</span>' +
        '</div>' +
        '<div class="ringwrap">' +
        '<div class="ring">' +
        '<svg viewBox="0 0 120 120" aria-hidden="true">' +
        '<circle class="ring__bg" cx="60" cy="60" r="52"/>' +
        '<circle class="ring__fg" cx="60" cy="60" r="52" ' +
        'stroke-dasharray="' + C.toFixed(1) + '" ' +
        'stroke-dashoffset="' + (C - C * pct / 100).toFixed(1) + '"/>' +
        '</svg>' +
        '<div class="ring__label">' +
        '<span class="ring__pct">' + pct + '%</span>' +
        '<span class="ring__num">' + cur + ' / ' + total + '</span>' +
        '</div>' +
        '</div>' +
        '<div class="ringwrap__text">' +
        '一共 <b>' + all.length + '</b> 条长期目标' +
        (total ? '，攒了 <b>' + cur + '</b> / ' + total + ' 步' : '') +
        '<br><span class="dim">点计划文字就是 +1</span>' +
        '</div>' +
        '</div>';
    }

    var pr = DM.logic.planProgress(list);
    return '<div class="page__head">' +
      '<h1 class="page__title">我的计划</h1>' +
      '<span class="page__sub">' + U.dateCN(new Date()) + '</span>' +
      '</div>' +
      '<div class="progress">' +
      '<div class="progress__track"><i class="progress__fill" style="width:' + pr.percent + '%"></i></div>' +
      '<div class="progress__num">' + pr.done + ' / ' + pr.total + '</div>' +
      '</div>';
  }

  function progHtml(p) {
    if (!p.target || p.target.total <= 0) return '';
    var pct = Math.round(p.target.cur / p.target.total * 100);
    return '<span class="plan__prog">' +
      '<button class="plan__minus" type="button" data-act="minus" aria-label="减一" title="减一">−</button>' +
      '<span class="plan__progtrack"><i style="width:' + pct + '%"></i></span>' +
      '<span class="plan__prognum">' + p.target.cur + '/' + p.target.total + '</span>' +
      '</span>';
  }

  function tplRow(p, showDay) {
    var done = DM.logic.planDone(p);
    var cls = 'plan' + (done ? ' is-done' : '') + (p.important ? ' is-important' : '');
    var star = p.important ? 'star-fill' : 'star';

    var textHtml = editingId === p.id
      ? '<input class="plan__edit" maxlength="100" value="' + U.esc(p.text) + '">'
      : '<span class="plan__text" title="' +
      (p.target ? '点一下进度 +1' : '点一下打勾') + '"><span class="strike">' + U.esc(p.text) + '</span></span>';

    // 已完成里可能混着前几天的，标一下是哪天的，别看成今天的
    var dayTag = '';
    if (showDay && p.date && p.date !== U.todayStr()) {
      var d = U.parseDate(p.date);
      if (d) dayTag = '<span class="plan__due">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span>';
    }

    return '<li class="' + cls + '" data-id="' + U.esc(p.id) + '">' +
      '<button class="plan__star" type="button" data-act="star" aria-label="标为重要">' + icon(star) + '</button>' +
      (p.time ? '<span class="plan__time">' + U.esc(p.time) + '</span>' : '') +
      textHtml +
      progHtml(p) +
      (p.carriedFrom ? '<span class="plan__carried">← 昨天</span>' : '') +
      dayTag +
      (p.dueNote ? '<span class="plan__due">' + U.esc(p.dueNote) + '</span>' : '') +
      '<button class="plan__edit-btn" type="button" data-act="edit" aria-label="改文字" title="改文字">' +
      icon('pencil') + '</button>' +
      '<button class="plan__del" type="button" data-act="del" aria-label="删除">' + icon('x') + '</button>' +
      '</li>';
  }

  function tplDateGroup(dayStr, items) {
    var d = U.parseDate(dayStr);
    var label = d ? (d.getMonth() + 1) + '/' + d.getDate() : dayStr;
    return '<div class="plans__sep">' + label + '</div>' +
      '<ul class="plans">' + items.map(function (p) { return tplRow(p); }).join('') + '</ul>';
  }

  /* ---------------- 渲染 ---------------- */

  var DONE_SHOW = 5;   // 列表里最多露几条已完成，其余收进「已完成」里

  function tplDoneEntry(total) {
    return '<button class="done-entry" type="button" data-act="done-list">已完成 ' +
      total + ' 条 ›</button>';
  }

  /**
   * 已完成是全局的，不按 tab 当天切：
   * 「今天」看今天和以前的（未来的单子在各自日期组里），「长期」只看长期的。
   * 这样昨天做完的几件事也能露在最近几条里。
   */
  function donePool() {
    var today = U.todayStr();
    return plans().filter(function (p) {
      if (tab === 'long') return p.date === null;
      return p.date !== null && p.date <= today;
    });
  }

  function doneSource() {
    return DM.logic.recentDone(donePool(), DONE_SHOW);
  }

  function render() {
    if (!host) return;

    var html = tplHead(tab === 'long' ? longList() : todayList());
    html += tplTabs();

    if (tab === 'long') {
      var lg = longList();
      var lgInfo = doneSource();
      var lgOpen = lg.filter(function (p) { return !DM.logic.planDone(p); });
      if (!lg.length) {
        html += '<div class="empty">还没有长期计划。<br>点下面的「添加」加一个没有日期的目标。</div>';
      } else {
        if (lgOpen.length) html += '<ul class="plans">' + lgOpen.map(function (p) { return tplRow(p); }).join('') + '</ul>';
        if (lgInfo.shown.length) {
          html += '<div class="plans__sep">已完成</div>' +
            '<ul class="plans plans--done">' +
            lgInfo.shown.map(function (p) { return tplRow(p); }).join('') + '</ul>';
        }
        if (lgInfo.total) html += tplDoneEntry(lgInfo.total);
      }
    } else {
      var list = todayList();
      var info = doneSource();
      var open = list.filter(function (p) { return !DM.logic.planDone(p); });

      if (!list.length) {
        html += '<div class="empty">今天还没安排。想到一件就加一件。</div>';
      } else {
        if (open.length) html += '<ul class="plans">' + open.map(function (p) { return tplRow(p); }).join('') + '</ul>';
        if (info.shown.length) {
          html += '<div class="plans__sep">已完成</div>' +
            '<ul class="plans plans--done">' +
            info.shown.map(function (p) { return tplRow(p, true); }).join('') + '</ul>';
        }
        if (info.total) html += tplDoneEntry(info.total);
        if (!open.length) html += '<div class="plans__all-done">收工。</div>';
      }

      var fut = futureList();
      if (fut.length) {
        var byDay = {};
        fut.forEach(function (p) {
          (byDay[p.date] = byDay[p.date] || []).push(p);
        });
        Object.keys(byDay).sort().forEach(function (d) {
          html += tplDateGroup(d, byDay[d]);
        });
      }
    }

    html += '<form class="add" id="add-form">' +
      '<input class="add__input" id="add-input" maxlength="100" autocomplete="off" ' +
      'placeholder="+ 加一件' + (tab === 'long' ? '长期的事' : '今天的事') + '，回车确认">' +
      '</form>';

    host.innerHTML = html;

    // 右下角按钮挂在 body 下：放在 .page 里会被切页动画的 transform 困住，跟着内容高度乱跑
    DM.ui.fab('<button class="fab-custom" type="button" data-act="add">添加</button>');

    if (editingId) {
      var inp = host.querySelector('.plan__edit');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  /* ---------------- 操作 ---------------- */

  function toggleStar(id) {
    var p = findPlan(id);
    if (!p) return;
    p.important = !p.important;
    DM.store.save('plans');
    render();
  }

  function toggleDone(id, li) {
    var p = findPlan(id);
    if (!p) return;

    var wasDone = DM.logic.planDone(p);

    if (p.target && p.target.total > 0) {
      // 有进度：点一下 +1，到总数自动算完成
      var full = DM.logic.planBump(p);
      p.done = full;
      p.doneAt = full ? U.nowIso() : null;
    } else {
      p.done = !p.done;
      p.doneAt = p.done ? U.nowIso() : null;
    }

    DM.store.save('plans');

    var nowDone = DM.logic.planDone(p);

    // 刚好完成：先播「一笔划过」，再重绘
    if (li && !wasDone && nowDone) {
      li.classList.add('is-completing');
      clearTimeout(commitTimer);
      commitTimer = setTimeout(render, 460);
      setTimeout(checkAllDone, 520);
      return;
    }

    if (li) li.classList.toggle('is-done', nowDone);
    clearTimeout(commitTimer);
    commitTimer = setTimeout(render, 300);
  }

  /** 今天的事全做完了 → 撒一下就收 */
  function checkAllDone() {
    if (tab !== 'today') return;
    var list = todayList();
    if (!list.length) return;
    for (var i = 0; i < list.length; i++) {
      if (!DM.logic.planDone(list[i])) return;
    }
    celebrate();
  }

  function celebrate() {
    DM.ui.celebrate();
  }

  /** 进度减一：误加时回滚 */
  function planMinus(id) {
    var p = findPlan(id);
    if (!p || !p.target || p.target.total <= 0) return;
    DM.logic.planUnbump(p);
    p.done = p.target.cur >= p.target.total;
    p.doneAt = p.done ? (p.doneAt || U.nowIso()) : null;
    DM.store.save('plans');
    render();
  }

  function removePlan(id) {    var list = plans();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    var removed = list.splice(idx, 1)[0];
    DM.store.save('plans');
    render();
    DM.ui.undo('已删除「' + removed.text + '」', function () {
      plans().splice(idx, 0, removed);
      DM.store.save('plans');
      render();
    });
  }

  function startEdit(id) {
    editingId = id;
    render();
  }

  function commitEdit(id, value) {
    if (editingId !== id) return;
    editingId = null;
    var t = String(value == null ? '' : value).trim();
    var p = findPlan(id);
    if (p && t && t !== p.text) {
      p.text = t.slice(0, 100);
      DM.store.save('plans');
    }
    render();
  }

  /** 加一条计划；opts.date 传 null 表示长期 */
  function addPlan(text, opts) {
    var t = String(text || '').trim();
    if (!t) return false;

    opts = opts || {};
    var date = opts.date === undefined ? (tab === 'long' ? null : U.todayStr()) : opts.date;
    var target = opts.target || null;

    plans().push({
      id: U.uid('p'),
      date: date,
      text: t.slice(0, 100),
      time: opts.time && /^\d{2}:\d{2}$/.test(opts.time) ? opts.time : null,
      target: target,
      dueNote: '',
      important: false,
      done: false,
      doneAt: null,
      createdAt: U.nowIso(),
      rolled: false,
      carriedFrom: null
    });
    DM.store.save('plans');
    render();
    var inp = host.querySelector('#add-input');
    if (inp) inp.focus();
    return true;
  }

  /* ---------------- 已完成 ----------------
   * 列表里只露最近几条，剩下的收在这里：能看历史、能恢复成没做完、能删。
   */

  function openDoneList() {
    var all = DM.logic.recentDone(donePool(), 9999).all;
    if (!all.length) { DM.ui.toast('还没有做完的事'); return; }

    var today = U.todayStr();
    var rows = all.map(function (p) {
      var doneDay = p.doneAt ? p.doneAt.slice(5, 10).replace('-', '/') : '';
      var where = p.date === null ? '长期' : (p.date === today ? '今天' : p.date.slice(5).replace('-', '/'));
      // 完成日和计划所属日是同一天就只说一次
      if (where === doneDay) where = '';
      var meta = [doneDay ? doneDay + ' 做完' : '', where].filter(Boolean).join(' · ');
      return '<div class="donerow" data-id="' + U.esc(p.id) + '">' +
        '<span class="donerow__text">' + U.esc(p.text) + '</span>' +
        '<span class="donerow__meta">' + U.esc(meta) + '</span>' +
        '<span class="donerow__hint">点一下恢复</span>' +
        '<button class="icon-btn" type="button" data-act="del-done" aria-label="删除">' +
        icon('trash') + '</button>' +
        '</div>';
    }).join('');

    var box = DM.ui.openModal({
      title: '已完成 ' + all.length + ' 条',
      body: '<p class="dim" style="margin:0 0 6px;font-size:12.5px">' +
        '点一条可以恢复成没做完；右边的 × 删掉它。</p>' +
        '<div class="donelist">' + rows + '</div>',
      footer: '<button class="btn btn--ghost" type="button" data-act="close">关闭</button>'
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="close"]')) { DM.ui.closeModal(); return; }
      var row = e.target.closest('.donerow');
      if (!row) return;
      if (e.target.closest('[data-act="del-done"]')) { DM.ui.closeModal(); removePlan(row.dataset.id); return; }
      restorePlan(row.dataset.id);
    });
  }

  /** 完成 → 未完成 */
  function restorePlan(id) {
    var p = findPlan(id);
    if (!p) return;
    if (p.target && p.target.total > 0) {
      p.target.cur = Math.max(0, p.target.total - 1);   // 进度型的退一步才算没做完
      p.done = false;
    } else {
      p.done = false;
    }
    p.doneAt = null;
    DM.store.save('plans');
    DM.ui.closeModal();
    render();
    DM.ui.toast('已恢复');
  }

  /* ---------------- 添加弹层 ---------------- */

  /** 加一条计划；传 editPlan 时是编辑（内容、日期、时间、进度都能改） */
  function openCustom(editPlan) {
    var isEdit = !!editPlan;
    var p = editPlan || null;

    var modeNow = 'today';
    if (p) modeNow = p.date === null ? 'none' : 'date';

    var body =
      '<div class="field"><label class="field__label" for="c-text">内容</label>' +
      '<input class="input" id="c-text" maxlength="100" placeholder="比如 读完《城市天际线》设计书" value="' +
      (p ? U.esc(p.text) : '') + '"></div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="c-mode">放在哪</label>' +
      '<select class="select" id="c-mode">' +
      '<option value="today"' + (modeNow === 'today' ? ' selected' : '') + '>今天</option>' +
      '<option value="date"' + (modeNow === 'date' ? ' selected' : '') + '>指定一天</option>' +
      '<option value="none"' + (modeNow === 'none' ? ' selected' : '') + '>长期（没有日期）</option>' +
      '</select></div>' +
      '<div class="field"><label class="field__label" for="c-date">哪天</label>' +
      '<input class="input" type="date" id="c-date" value="' +
      (p && p.date ? p.date : U.todayStr()) + '"' + (modeNow === 'date' ? '' : ' disabled') + '></div>' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="c-time">几点（可不填）</label>' +
      '<input class="input" type="time" id="c-time" value="' + (p && p.time ? p.time : '') + '"></div>' +
      '<div class="field"><label class="field__label" for="c-cur">已经做到</label>' +
      '<input class="input" type="number" id="c-cur" min="0" max="999" value="' +
      (p && p.target ? p.target.cur : 0) + '"></div>' +
      '</div>' +
      '<div class="field"><label class="field__label" for="c-total">总共（0 = 不记进度）</label>' +
      '<input class="input" type="number" id="c-total" min="0" max="999" value="' +
      (p && p.target ? p.target.total : 0) + '"></div>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="save">' +
      (isEdit ? '保存' : '加上') + '</button>';

    var box = DM.ui.openModal({
      title: isEdit ? '改这条计划' : '添加计划',
      body: body,
      footer: foot
    });

    var modeEl = box.querySelector('#c-mode');
    var dateEl = box.querySelector('#c-date');
    modeEl.addEventListener('change', function () {
      dateEl.disabled = modeEl.value !== 'date';
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (!e.target.closest('[data-act="save"]')) return;

      var text = String(box.querySelector('#c-text').value || '').trim();
      if (!text) { DM.ui.toast('内容不能为空'); return; }

      var mode = modeEl.value;
      var date = U.todayStr();
      if (mode === 'none') date = null;
      else if (mode === 'date') {
        var dv = String(dateEl.value || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dv)) { DM.ui.toast('先选个日期'); return; }
        date = dv;
      }

      var cur = parseInt(box.querySelector('#c-cur').value, 10) || 0;
      var total = parseInt(box.querySelector('#c-total').value, 10) || 0;
      var target = null;
      if (total > 0) {
        total = Math.min(999, total);
        target = { cur: Math.max(0, Math.min(total, cur)), total: total };
      }

      var timeRaw = String(box.querySelector('#c-time').value || '');
      var time = /^\d{2}:\d{2}$/.test(timeRaw) ? timeRaw : null;

      if (isEdit) {
        p.text = text.slice(0, 100);
        p.date = date;
        p.time = time;
        p.target = target;
        if (target) p.done = target.cur >= target.total;
        DM.store.save('plans');
        DM.ui.closeModal();
        render();
        DM.ui.toast('改好了');
        return;
      }

      addPlan(text, { date: date, target: target, time: time });
      DM.ui.closeModal();
      DM.ui.toast(date === null ? '加进长期了' : '加上了');
    });
  }

  /* ---------------- 生命周期 ---------------- */

  function mount(el) {
    host = el;
    if (el.__dmTodayBound) return;
    el.__dmTodayBound = true;

    el.addEventListener('click', function (e) {
      var tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        tab = tabBtn.dataset.tab;
        editingId = null;
        render();
        DM.ui.replayIn(host);
        return;
      }

      var li = e.target.closest('.plan');
      if (li) {
        var id = li.dataset.id;

        var actEl = e.target.closest('[data-act]');
        if (actEl) {
          var act = actEl.dataset.act;
          if (act === 'star') { toggleStar(id); return; }
          if (act === 'toggle') { toggleDone(id, li); return; }
          if (act === 'minus') { planMinus(id); return; }
          if (act === 'edit') { openCustom(findPlan(id)); return; }
          if (act === 'del') { removePlan(id); return; }
          return;
        }

        // 点文字 = 打勾（有进度的 +1）。文字外面包着 .strike，点到里面的字也要认
        if (e.target.closest('.plan__text')) { toggleDone(id, li); }
        return;
      }

      if (e.target.closest('[data-act="done-list"]')) { openDoneList(); return; }
    });

    host.addEventListener('keydown', function (e) {
      var inp = e.target;
      if (!inp.classList || !inp.classList.contains('plan__edit')) return;
      var li = inp.closest('.plan');
      if (!li) return;
      var id = li.dataset.id;

      if (e.key === 'Enter') { e.preventDefault(); commitEdit(id, inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); editingId = null; render(); }
    });

    host.addEventListener('focusout', function (e) {
      var inp = e.target;
      if (!inp.classList || !inp.classList.contains('plan__edit')) return;
      var li = inp.closest('.plan');
      if (!li) return;
      var id = li.dataset.id;
      setTimeout(function () { commitEdit(id, inp.value); }, 0);
    });

    host.addEventListener('submit', function (e) {
      var form = e.target.closest('#add-form');
      if (!form) return;
      e.preventDefault();
      var inp = host.querySelector('#add-input');
      addPlan(inp ? inp.value : '');
    });
  }

  /* 跨天结转：供 app.js 在启动与跨零点时调用 */
  DM.rollover = function () {
    var today = U.todayStr();
    var yesterday = U.dateStr(U.addDays(U.parseDate(today), -1));
    var n = DM.logic.rollover(DM.store.get('plans'), today, yesterday);
    if (n) DM.store.save('plans');
    return n;
  };

  DM.page.today = {
    mount: mount,
    render: render,
    unmount: function () { host = null; editingId = null; DM.ui.fab(''); },
    /** 右下角「添加」按钮（挂在 body 的 #fab-root 里，点击由 app.js 转过来） */
    onFab: function (act) {
      if (act === 'add') openCustom();
    },
    onEsc: function () {
      if (editingId) { editingId = null; render(); return true; }

      // 输入框正在输入：Esc 清空它（PRD D1）
      var active = document.activeElement;
      if (active && active.classList && active.classList.contains('add__input')) {
        if (active.value) { active.value = ''; return true; }
      }
      return false;
    },
    // 给测试用
    _add: function (t) { return addPlan(t); },
    _setTab: function (t) { tab = t; },
    _celebrate: celebrate
  };
})(window);
