/* 冬墨 · 拾念
 * 随手记一个念头：只存时间 + 文字。板块页只负责回头看。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var editingId = null;

  function ideas() { return DM.store.get('ideas'); }

  function fmtWhen(iso) { return U.fmtWhen(iso); }

  function tplHead() {
    return '<div class="page__head">' +
      '<h1 class="page__title">拾念</h1>' +
      '<span class="page__sub">' + ideas().length + ' 条</span>' +
      '</div>';
  }

  function tplAdd() {
    return '<form class="add add--top" id="add-form">' +
      '<input class="add__input" id="add-input" maxlength="500" autocomplete="off" ' +
      'placeholder="想到什么就记下来，回车存下">' +
      '</form>';
  }

  function tplItem(it) {
    var editing = editingId === it.id;
    var body = editing
      ? '<input class="idea__edit" maxlength="500" value="' + U.esc(it.text) + '">'
      : '<span class="idea__text">' + U.esc(it.text) + '</span>';

    return '<li class="idea' + (editing ? ' is-editing' : '') + (it.done ? ' is-done' : '') +
      '" data-id="' + U.esc(it.id) + '">' +
      '<div class="idea__row">' +
      body +
      '<span class="idea__time">' + fmtWhen(it.createdAt) + '</span>' +
      '</div>' +
      '<button class="idea__done" type="button" data-act="done">' +
      (it.done ? '已实现' : '未实现') + '</button>' +
      '<button class="idea__edit-btn" type="button" data-act="edit" aria-label="改文字" title="改文字">' +
      icon('pencil') + '</button>' +
      '<button class="idea__del" type="button" data-act="del" aria-label="删除">' + icon('x') + '</button>' +
      '</li>';
  }

  function render() {
    if (!host) return;
    var list = ideas();
    var body = list.length
      ? '<ul class="ideas">' + list.map(tplItem).join('') + '</ul>'
      : '<div class="empty">这里还空着。想到什么，随手记一句。</div>';

    host.innerHTML = tplHead() + tplAdd() + body;

    if (editingId) {
      var inp = host.querySelector('.idea__edit');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  /* ---------------- 操作 ---------------- */

  function addIdea(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    DM.store.get('ideas').unshift({
      id: U.uid('i'),
      text: t.slice(0, 500),
      done: false,
      createdAt: U.nowIso()
    });
    DM.store.save('ideas');
    return true;
  }

  /** 切换「已实现」 */
  function toggleIdeaDone(id) {
    var list = ideas();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id) continue;
      list[i].done = !list[i].done;
      DM.store.save('ideas');
      render();
      return;
    }
  }

  function removeIdea(id) {    var list = ideas();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { idx = i; break; }
    if (idx < 0) return;

    var removed = list.splice(idx, 1)[0];
    DM.store.save('ideas');
    render();
    DM.ui.undo('已删掉一条', function () {
      ideas().splice(idx, 0, removed);
      DM.store.save('ideas');
      render();
    });
  }

  function commitEdit(id, value) {
    if (editingId !== id) return;
    editingId = null;
    var t = String(value == null ? '' : value).trim();
    var list = ideas();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id) continue;
      if (t && t !== list[i].text) {
        list[i].text = t.slice(0, 500);
        DM.store.save('ideas');
      }
      break;
    }
    render();
  }

  /* ---------------- 生命周期 ---------------- */

  function mount(el) {
    host = el;
    if (el.__dmIdeasBound) return;
    el.__dmIdeasBound = true;

    el.addEventListener('click', function (e) {
      var li = e.target.closest('.idea');
      if (!li) return;
      var id = li.dataset.id;

      var actEl = e.target.closest('[data-act]');
      if (actEl && actEl.dataset.act === 'del') { removeIdea(id); return; }
      if (actEl && actEl.dataset.act === 'edit') { editingId = id; render(); return; }
      if (actEl && actEl.dataset.act === 'done') { toggleIdeaDone(id); return; }
    });

    el.addEventListener('keydown', function (e) {
      var inp = e.target;
      if (!inp.classList || !inp.classList.contains('idea__edit')) return;
      var li = inp.closest('.idea');
      if (!li) return;
      var id = li.dataset.id;

      if (e.key === 'Enter') { e.preventDefault(); commitEdit(id, inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); editingId = null; render(); }
    });

    el.addEventListener('focusout', function (e) {
      var inp = e.target;
      if (!inp.classList || !inp.classList.contains('idea__edit')) return;
      var li = inp.closest('.idea');
      if (!li) return;
      var id = li.dataset.id;
      setTimeout(function () { commitEdit(id, inp.value); }, 0);
    });

    el.addEventListener('submit', function (e) {
      if (!e.target.closest('#add-form')) return;
      e.preventDefault();
      var inp = host.querySelector('#add-input');
      if (addIdea(inp ? inp.value : '')) {
        render();
        var next = host.querySelector('#add-input');
        if (next) next.focus();
      }
    });
  }

  /** 首页快速记录也走这个 */
  DM.ideasAdd = addIdea;

  DM.page.ideas = {
    mount: mount,
    render: render,
    unmount: function () { host = null; editingId = null; },
    onEsc: function () {
      if (editingId) { editingId = null; render(); return true; }
      return false;
    }
  };
})(window);
