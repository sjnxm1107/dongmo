/* 冬墨 · 今日计划
 * 一页一天：未完成在前（重要优先），已完成沉底，底部常驻输入框。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var editingId = null;
  var commitTimer = null;

  function plans() { return DM.store.get('plans'); }
  function todayList() { return DM.logic.plansOn(plans(), U.todayStr()); }
  function findPlan(id) {
    var list = plans();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------------- 模板 ---------------- */

  function tplHead(list) {
    var pr = DM.logic.planProgress(list);
    return '<div class="page__head">' +
      '<h1 class="page__title">今日计划</h1>' +
      '<span class="page__sub">' + U.dateCN(new Date()) + '</span>' +
      '</div>' +
      '<div class="progress">' +
      '<div class="progress__track"><i class="progress__fill" style="width:' + pr.percent + '%"></i></div>' +
      '<div class="progress__num">' + pr.done + ' / ' + pr.total + '</div>' +
      '</div>';
  }

  function tplRow(p) {
    var cls = 'plan' + (p.done ? ' is-done' : '') + (p.important ? ' is-important' : '');
    var star = p.important ? 'star-fill' : 'star';
    var check = p.done ? 'check-circle' : 'circle';

    var textHtml = editingId === p.id
      ? '<input class="plan__edit" maxlength="100" value="' + U.esc(p.text) + '">'
      : '<span class="plan__text" title="点一下改">' + U.esc(p.text) + '</span>';

    return '<li class="' + cls + '" data-id="' + U.esc(p.id) + '">' +
      '<button class="plan__star" type="button" data-act="star" aria-label="标为重要">' + icon(star) + '</button>' +
      '<button class="plan__check" type="button" data-act="toggle" aria-label="完成">' + icon(check) + '</button>' +
      textHtml +
      (p.carriedFrom ? '<span class="plan__carried">← 昨天</span>' : '') +
      (p.dueNote ? '<span class="plan__due">' + U.esc(p.dueNote) + '</span>' : '') +
      '<button class="plan__del" type="button" data-act="del" aria-label="删除">' + icon('x') + '</button>' +
      '</li>';
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (!host) return;
    var list = todayList();
    var open = [], done = [];
    for (var i = 0; i < list.length; i++) (list[i].done ? done : open).push(list[i]);

    var html = tplHead(list);

    if (!list.length) {
      html += '<div class="empty">今天还没安排。想到一件就加一件。</div>';
    } else {
      if (open.length) {
        html += '<ul class="plans">' + open.map(tplRow).join('') + '</ul>';
      }
      if (done.length) {
        html += '<div class="plans__sep">已完成 ' + done.length + '</div>' +
          '<ul class="plans plans--done">' + done.map(tplRow).join('') + '</ul>';
      }
      if (!open.length) {
        html += '<div class="plans__all-done">收工。</div>';
      }
    }

    html += '<form class="add" id="add-form">' +
      '<input class="add__input" id="add-input" maxlength="100" autocomplete="off" ' +
      'placeholder="+ 加一件事，回车确认">' +
      '</form>';

    host.innerHTML = html;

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
    p.done = !p.done;
    p.doneAt = p.done ? U.nowIso() : null;
    DM.store.save('plans');
    if (li) li.classList.toggle('is-done', p.done);
    clearTimeout(commitTimer);
    commitTimer = setTimeout(render, 320);
  }

  function removePlan(id) {
    var list = plans();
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

  function addPlan(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    plans().push({
      id: U.uid('p'),
      date: U.todayStr(),
      text: t.slice(0, 100),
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

  /* ---------------- 生命周期 ---------------- */

  function mount(el) {
    host = el;
    if (el.__dmTodayBound) return;
    el.__dmTodayBound = true;

    el.addEventListener('click', function (e) {
      var li = e.target.closest('.plan');
      if (!li) return;
      var id = li.dataset.id;

      var actEl = e.target.closest('[data-act]');
      if (actEl) {
        var act = actEl.dataset.act;
        if (act === 'star') { toggleStar(id); return; }
        if (act === 'toggle') { toggleDone(id, li); return; }
        if (act === 'del') { removePlan(id); return; }
        return;
      }

      if (e.target.classList.contains('plan__text')) { startEdit(id); }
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
    unmount: function () { host = null; editingId = null; },
    onEsc: function () {
      if (editingId) { editingId = null; render(); return true; }
      return false;
    },
    // 给测试用
    _add: function (t) { return addPlan(t); }
  };
})(window);
