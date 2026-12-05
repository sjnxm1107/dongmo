/* 冬墨 · 考试
 * 主界面在课程表页的右侧抽屉里；课程表网格只标一个「考」字，首页显示倒计时。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  function exams() { return DM.store.get('exams'); }

  function findExam(id) {
    var list = exams();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------------- 列表 ---------------- */

  function tplItem(e, now) {
    var cd = DM.logic.examCountdown(e, now);
    var state = cd ? ' is-' + cd.state : '';
    var text = cd ? cd.text : '';
    var d = U.parseDate(e.date);
    var when = d ? (d.getMonth() + 1) + '月' + d.getDate() + '日' : e.date;

    return '<li class="examitem' + state + '" data-id="' + U.esc(e.id) + '">' +
      '<div class="examitem__main">' +
      '<div class="examitem__course">' + U.esc(e.course) + '</div>' +
      '<div class="examitem__meta">' + when + ' ' + U.esc(e.start) + '-' + U.esc(e.end) +
      (e.location ? ' · ' + U.esc(e.location) : '') + '</div>' +
      '</div>' +
      '<span class="examitem__cd">' + U.esc(text) + '</span>' +
      '<button class="examitem__del" type="button" data-act="del" aria-label="删除">' + icon('x') + '</button>' +
      '</li>';
  }

  function tplList() {
    var list = exams();
    if (!list.length) return '<div class="empty">还没有考试。点下面加一场。</div>';

    var now = new Date();
    var up = DM.logic.examsUpcoming(list, now);
    var upIds = {};
    up.forEach(function (e) { upIds[e.id] = 1; });
    var past = list.filter(function (e) { return !upIds[e.id]; });

    return '<ul class="examlist">' +
      up.map(function (e) { return tplItem(e, now); }).join('') +
      (past.length
        ? '<li class="examlist__sep">已经考完</li>' +
        past.map(function (e) { return tplItem(e, now); }).join('')
        : '') +
      '</ul>';
  }

  function refreshDrawer() {
    var box = document.querySelector('.exam-drawer');
    if (box) box.innerHTML = tplList();
  }

  /** 考试改动后：抽屉 + 课程表网格的「考」+ 首页都要跟着变 */
  function afterChange() {
    refreshDrawer();
    if (DM.page.courses && DM.page.courses.render) DM.page.courses.render();
    if (DM.page.home && DM.page.home.render) DM.page.home.render();
  }

  /* ---------------- 抽屉 ---------------- */

  function open() {
    DM.ui.openDrawer({
      title: '考试',
      body: '<div class="exam-drawer">' + tplList() + '</div>' +
        '<div style="margin-top:14px">' +
        '<button class="btn btn--primary btn--block" type="button" data-act="add">' +
        icon('plus') + '新建考试</button></div>',
      onMount: function (el) {
        el.addEventListener('click', function (ev) {
          if (ev.target.closest('[data-act="add"]')) { openForm(null); return; }

          var del = ev.target.closest('[data-act="del"]');
          if (del) {
            var li = del.closest('.examitem');
            if (li) removeExam(li.dataset.id);
            return;
          }

          var item = ev.target.closest('.examitem');
          if (item) openForm(item.dataset.id);
        });
      }
    });
  }

  /* ---------------- 表单 ---------------- */

  function openForm(id) {
    var e = id ? findExam(id) : null;
    var isNew = !e;

    var body =
      '<div class="field"><label class="field__label" for="e-course">科目</label>' +
      '<input class="input" id="e-course" maxlength="60" value="' + U.esc(e ? e.course : '') + '"></div>' +
      '<div class="field"><label class="field__label" for="e-date">日期</label>' +
      '<input class="input" type="date" id="e-date" value="' + (e ? e.date : U.dateStr(new Date())) + '"></div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="e-start">开始</label>' +
      '<input class="input" type="time" id="e-start" value="' + (e ? U.esc(e.start) : '08:00') + '"></div>' +
      '<div class="field"><label class="field__label" for="e-end">结束</label>' +
      '<input class="input" type="time" id="e-end" value="' + (e ? U.esc(e.end) : '10:00') + '"></div>' +
      '</div>' +
      '<div class="field"><label class="field__label" for="e-loc">考场</label>' +
      '<input class="input" id="e-loc" maxlength="60" placeholder="3号楼-615" value="' +
      U.esc(e ? e.location : '') + '"></div>' +
      '<div class="field"><label class="field__label" for="e-note">备注</label>' +
      '<input class="input" id="e-note" maxlength="100" placeholder="座位号、注意事项…" value="' +
      U.esc(e ? e.note : '') + '"></div>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="save">保存</button>';

    var box = DM.ui.openModal({ title: isNew ? '新建考试' : '编辑考试', body: body, footer: foot });

    box.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (!ev.target.closest('[data-act="save"]')) return;

      var course = String(box.querySelector('#e-course').value || '').trim();
      if (!course) { DM.ui.toast('科目不能为空'); return; }

      var date = String(box.querySelector('#e-date').value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { DM.ui.toast('日期没填对'); return; }

      var start = box.querySelector('#e-start').value || '08:00';
      var end = box.querySelector('#e-end').value || '10:00';
      if (U.hhmmToMin(end) <= U.hhmmToMin(start)) { DM.ui.toast('结束时间要比开始晚'); return; }

      var obj = {
        id: e ? e.id : U.uid('e'),
        course: course.slice(0, 60),
        date: date,
        start: start,
        end: end,
        location: String(box.querySelector('#e-loc').value || '').trim().slice(0, 60),
        note: String(box.querySelector('#e-note').value || '').trim().slice(0, 100)
      };

      var list = exams();
      var idx = -1;
      for (var i = 0; i < list.length; i++) if (list[i].id === obj.id) { idx = i; break; }
      if (idx >= 0) list[idx] = obj;
      else list.push(obj);

      DM.store.save('exams');
      DM.ui.closeModal();
      afterChange();
      DM.ui.toast(isNew ? '加了一场考试' : '改好了');
    });
  }

  /* ---------------- 删除 ---------------- */

  function removeExam(id) {
    var list = exams();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { idx = i; break; }
    if (idx < 0) return;

    var removed = list.splice(idx, 1)[0];
    DM.store.save('exams');
    afterChange();
    DM.ui.undo('已删掉这场考试', function () {
      exams().splice(idx, 0, removed);
      DM.store.save('exams');
      afterChange();
    });
  }

  DM.exams = {
    open: open,
    refresh: refreshDrawer,
    count: function () { return exams().length; }
  };
})(window);
