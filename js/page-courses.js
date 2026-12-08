/* 冬墨 · 课程表
 * 周网格 + 周次过滤 + 新建/编辑/删除抽屉。
 * 视图部分：tpl.* 只产 HTML 字符串，事件统一委托在 host 上。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var viewWeek = null;
  var viewDay = null;      // 手机端单日视图看的是星期几（1=周一）
  var dayPinned = false;   // 用户手动点过某天：不再自动跟着「今天」走

  /** 周次选择器最多显示到第几周：至少 20，且要覆盖当前周和所有课程已经用到的周 */
  function weekLimit() {
    var maxW = 20;
    var cur = currentWeek();
    if (cur > maxW) maxW = cur;

    var list = courses();
    for (var i = 0; i < list.length; i++) {
      var ws = list[i].weeks || [];
      for (var j = 0; j < ws.length; j++) {
        if (ws[j] > maxW) maxW = ws[j];
      }
    }
    return Math.min(30, maxW + 2);   // 留两周余量
  }

  function settings() { return DM.store.get('settings'); }
  function courses() { return DM.store.get('courses'); }
  function currentWeek() { return U.weekOf(new Date(), settings().termStart); }

  function ensureWeek() {
    if (viewWeek == null) viewWeek = U.clamp(currentWeek(), 1, 30);
  }

  function coursesOfWeek(w) {
    return DM.logic.coursesOfWeek(courses(), w);
  }

  function timeRange(c) {
    var m = DM.logic.courseSpan(c, settings());
    if (!m) return '';
    return U.minToHHMM(m.start) + '–' + U.minToHHMM(m.end);
  }

  function weekText(weeks) {
    if (!weeks || !weeks.length) return '每周';
    return U.ranges(weeks);
  }

  /** 同一门课永远同一个颜色：按课名散列取 1-8（同名不同时段也统一） */
  function colorClass(name) {
    var s = String(name || '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'course--c' + ((h >>> 0) % 8 + 1);
  }
  /* ---------------- 模板 ---------------- */

  function tplHead() {
    return '<div class="page__head">' +
      '<h1 class="page__title">课程表</h1>' +
      '<span class="page__sub">' + U.esc(settings().termName) + '</span>' +
      '<div class="page__tools">' +
      '<button class="btn" data-act="exams" type="button">' + icon('bulb') + '<span>考试</span></button>' +
      '<button class="btn" data-act="import" type="button"><span>导入课表</span></button>' +
      '<button class="btn btn--primary" data-act="new" type="button">' +
      icon('plus') + '<span>新建课程</span></button>' +
      '</div></div>';
  }

  /** 现在是不是「本周 + 今天那一天」——只有这种时候「今天」按钮才该灰掉 */
  function atToday() {
    if (viewWeek !== currentWeek()) return false;
    if (!isNarrow()) return true;                       // 电脑端只看周
    return viewDay === DM.logic.dayIndex(new Date());
  }
  function tplWeekbar(w) {
    var dates = U.weekDates(settings().termStart, w);
    var a = dates[0], b = dates[6];
    var range = (a.getMonth() + 1) + '/' + a.getDate() + ' – ' + (b.getMonth() + 1) + '/' + b.getDate();
    var cur = currentWeek();
    var note = '';
    if (w < 1) note = '开学前';
    else if (cur > 20 && w > 20) note = '学期已结束';

    return '<div class="weekbar">' +
      '<button class="icon-btn" data-act="prev" type="button" aria-label="上一周">' + icon('left') + '</button>' +
      '<div class="weekbar__label"><b>第 ' + w + ' 周</b><span>' + range + '</span></div>' +
      '<button class="icon-btn" data-act="next" type="button" aria-label="下一周">' + icon('right') + '</button>' +
      '<button class="btn btn--sm" data-act="today" type="button"' + (atToday() ? ' disabled' : '') + '>今天</button>' +
      (note ? '<span class="weekbar__note">' + note + '</span>' : '') +
      '</div>';
  }

  function tplGrid(w) {
    var st = settings();
    var slots = st.slotTimes;
    var dates = U.weekDates(st.termStart, w);
    var today = new Date();
    var isThisWeek = w === currentWeek();
    var rows = slots.length;

    var html = '<div class="grid-wrap"><div class="grid" style="--rows:' + rows + '">';

    var examsAll = DM.store.get('exams');

    html += '<div class="grid__corner"></div>';
    for (var d = 0; d < 7; d++) {
      var isToday = isThisWeek && U.isSameDay(dates[d], today);
      var dayExams = DM.logic.examsOn(examsAll, U.dateStr(dates[d]));
      var examMark = dayExams.length
        ? '<span class="grid__exam' + (dayExams.length > 1 ? ' is-many' : '') + '"' +
        ' data-act="exams" title="' + dayExams.length + ' 场考试">考</span>'
        : '';
      html += '<div class="grid__head' + (isToday ? ' is-today' : '') + '">' +
        '<b>' + U.weekdayCN(dates[d]).replace('周', '') + '</b>' +
        '<span>' + (dates[d].getMonth() + 1) + '/' + dates[d].getDate() + '</span>' +
        examMark +
        '</div>';
    }

    for (var s = 1; s <= rows; s++) {
      html += '<div class="grid__slot" style="grid-row:' + (s + 1) + '">' +
        '<b>' + s + '</b><span>' + slots[s - 1] + '</span></div>';
    }

    for (var r = 1; r <= rows; r++) {
      for (var c2 = 1; c2 <= 7; c2++) {
        var cellToday = isThisWeek && dates[c2 - 1] && U.isSameDay(dates[c2 - 1], today);
        html += '<div class="grid__cell' + (cellToday ? ' is-today' : '') + '" ' +
          'style="grid-row:' + (r + 1) + ';grid-column:' + (c2 + 1) + '"></div>';
      }
    }

    var nowIds = {};
    if (isThisWeek) {
      DM.logic.coursesAt(courses(), st, today).forEach(function (c) { nowIds[c.id] = true; });
    }

    var st2 = settings();
    coursesOfWeek(w).slice().sort(function (a, b) {
      return a.startSlot - b.startSlot || a.day - b.day;
    }).forEach(function (c) {
      var sp = DM.logic.courseSpan(c, st2);
      var base = U.hhmmToMin(st2.slotTimes[c.startSlot - 1] || '00:00');
      var startLine = c.startSlot + (sp.start - base) / 45;
      var lines = (sp.end - sp.start) / 45;
      html += '<button type="button" class="course ' + colorClass(c.name) + (nowIds[c.id] ? ' is-now' : '') +
        '" data-id="' + U.esc(c.id) + '" ' +
        'style="--col:' + (c.day - 1) + ';--top:' + startLine.toFixed(3) + ';--h:' + lines.toFixed(3) + '">' +
        '<span class="course__name">' + U.esc(c.name) + '</span>' +
        (c.teacher ? '<span class="course__meta">' + U.esc(c.teacher) + '</span>' : '') +
        (c.location ? '<span class="course__meta">' + U.esc(c.location) + '</span>' : '') +
        '</button>';
    });

    html += '</div></div>';
    return html;
  }

  /* ---------------- 手机端：单日视图 ---------------- */

  function isNarrow() {
    return !!(root.matchMedia && root.matchMedia('(max-width: 700px)').matches);
  }

  function ensureDay() {
    // 没手动点过某天，就永远跟着「今天」走（跨天/重新进页面都对）
    if (!dayPinned || viewDay == null) viewDay = DM.logic.dayIndex(new Date());
    if (viewDay < 1 || viewDay > 7) viewDay = 1;
  }

  function coursesOnDay(w, day) {
    return coursesOfWeek(w).filter(function (c) { return c.day === day; })
      .sort(function (a, b) { return a.startSlot - b.startSlot; });
  }

  /** 一~日 七个标签，有课的那天下面点个小点 */
  function tplDayTabs(w) {
    var dates = U.weekDates(settings().termStart, w);
    var today = new Date();
    var isThisWeek = w === currentWeek();

    var html = '<div class="daytabs">';
    for (var d = 1; d <= 7; d++) {
      var day = dates[d - 1];
      var isToday = isThisWeek && U.isSameDay(day, today);
      var has = coursesOnDay(w, d).length > 0;
      html += '<button type="button" class="daytab' + (d === viewDay ? ' is-active' : '') +
        (isToday ? ' is-today' : '') + '" data-day="' + d + '">' +
        '<b>' + U.weekdayCN(day).replace('周', '') + '</b>' +
        '<span>' + (day.getMonth() + 1) + '/' + day.getDate() + '</span>' +
        (has ? '<i class="daytab__dot"></i>' : '') +
        '</button>';
    }
    return html + '</div>';
  }

  function tplDayList(w, day) {
    var st = settings();
    var list = coursesOnDay(w, day);

    if (!list.length) {
      return '<div class="daylist"><div class="empty">这天没课。</div></div>';
    }

    var nowIds = {};
    DM.logic.coursesAt(courses(), st, new Date()).forEach(function (c) { nowIds[c.id] = true; });

    var html = '<div class="daylist">';
    list.forEach(function (c) {
      var sp = DM.logic.courseSpan(c, st);
      var from = st.slotTimes[c.startSlot - 1] || '';
      var to = '';
      if (sp) { from = U.minToHHMM(sp.start); to = U.minToHHMM(sp.end); }

      var meta = [c.teacher, c.location].filter(Boolean).join(' · ');
      var slot = '第 ' + c.startSlot + (c.endSlot > c.startSlot ? '–' + c.endSlot : '') + ' 节' +
        (to ? ' · ' + from + '–' + to : '');

      html += '<button type="button" class="dcourse' + (nowIds[c.id] ? ' is-now' : '') +
        '" data-id="' + U.esc(c.id) + '">' +
        '<span class="dcourse__time">' + U.esc(from) + '</span>' +
        '<i class="dcourse__dot"></i>' +
        '<span class="dcourse__name">' + U.esc(c.name) + '</span>' +
        (meta ? '<span class="dcourse__meta">' + U.esc(meta) + '</span>' : '') +
        '<span class="dcourse__meta">' + U.esc(slot) + '</span>' +
        '</button>';
    });
    return html + '</div>';
  }

  function tplDayView(w) {
    return '<div class="dayview">' + tplDayTabs(w) + tplDayList(w, viewDay) + '</div>';
  }

  /** 顶部「当前课程」横幅，与首页课程卡共用同一份文案 */
  function tplBanner() {
    var b = DM.logic.courseBanner(courses(), settings(), new Date());
    return '<div class="nowbar is-' + b.state + '">' +
      '<span class="nowbar__dot"></span>' +
      '<span class="nowbar__text">' + U.esc(b.text) + '</span>' +
      '</div>';
  }

  function tplDetail(c) {
    function row(k, v) {
      return '<div class="detail__row"><dt>' + k + '</dt><dd>' + U.esc(v) + '</dd></div>';
    }
    return '<dl class="detail">' +
      row('时间', U.weekdayCN(new Date(2026, 0, 5 + (c.day - 1))) + ' 第 ' + c.startSlot + '–' + c.endSlot + ' 节 · ' + timeRange(c)) +
      row('老师', c.teacher || '—') +
      row('教室', c.location || '—') +
      row('周次', weekText(c.weeks)) +
      row('备注', c.note || '—') +
      '</dl>';
  }

  function tplForm(c) {
    function opt(v, cur, label) {
      return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + label + '</option>';
    }
    var slots = settings().slotTimes;
    var dayOpts = '', startOpts = '', endOpts = '', weeksHtml = '';

    for (var d = 1; d <= 7; d++) dayOpts += opt(d, c.day, U.weekdayCN(new Date(2026, 0, 5 + (d - 1))));
    for (var s = 1; s <= slots.length; s++) {
      startOpts += opt(s, c.startSlot, s + ' 节');
      endOpts += opt(s, c.endSlot, s + ' 节');
    }
    for (var w = 1; w <= weekLimit(); w++) {
      var on = c.weeks.indexOf(w) >= 0;
      weeksHtml += '<button type="button" class="wk' + (on ? ' is-on' : '') + '" data-w="' + w + '">' + w + '</button>';
    }

    return '<div class="field">' +
      '<label class="field__label" for="f-name">课名</label>' +
      '<input class="input" id="f-name" name="name" maxlength="40" value="' + U.esc(c.name) + '" placeholder="例如 马克思主义基本原理">' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="f-teacher">老师</label>' +
      '<input class="input" id="f-teacher" name="teacher" maxlength="20" value="' + U.esc(c.teacher) + '"></div>' +
      '<div class="field"><label class="field__label" for="f-loc">教室</label>' +
      '<input class="input" id="f-loc" name="location" maxlength="30" value="' + U.esc(c.location) + '"></div>' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="f-day">星期</label>' +
      '<select class="select" id="f-day" name="day">' + dayOpts + '</select></div>' +
      '<div class="field"><label class="field__label" for="f-start">起始节</label>' +
      '<select class="select" id="f-start" name="startSlot">' + startOpts + '</select></div>' +
      '<div class="field"><label class="field__label" for="f-end">结束节</label>' +
      '<select class="select" id="f-end" name="endSlot">' + endOpts + '</select></div>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">上课周次<span class="field__hint">（不选 = 每周）</span></span>' +
      '<div class="weeks" data-role="weeks">' + weeksHtml + '</div>' +
      '<div class="weeks__quick">' +
      '<button type="button" class="btn btn--sm" data-wk="all">全选</button>' +
      '<button type="button" class="btn btn--sm" data-wk="none">清空</button>' +
      '<button type="button" class="btn btn--sm" data-wk="odd">单周</button>' +
      '<button type="button" class="btn btn--sm" data-wk="even">双周</button>' +
      '<button type="button" class="btn btn--sm" data-wk="first8">前 8 周</button>' +
      '</div></div>' +
      '<div class="field"><label class="field__label" for="f-note">备注</label>' +
      '<input class="input" id="f-note" name="note" maxlength="50" value="' + U.esc(c.note) + '" placeholder="课号、注意事项…">' +
      '</div>';
  }

  /* ---------------- 逻辑 ---------------- */

  function findOverlap(data, exceptId) {
    return DM.logic.findOverlap(courses(), data, exceptId);
  }

  function readForm(aside, origin) {
    var weeks = [];
    var shown = {};
    var wks = aside.querySelectorAll('.wk');
    for (var i = 0; i < wks.length; i++) {
      var w = +wks[i].getAttribute('data-w');
      shown[w] = true;
      if (wks[i].classList.contains('is-on')) weeks.push(w);
    }

    // 编辑时把页面上没渲染出来的周次原样保留，避免超上限的老数据被悄悄删掉
    if (origin && origin.weeks) {
      for (var k = 0; k < origin.weeks.length; k++) {
        var ow = origin.weeks[k];
        if (!shown[ow] && weeks.indexOf(ow) < 0) weeks.push(ow);
      }
    }
    weeks.sort(function (a, b) { return a - b; });

    return {
      name: (aside.querySelector('[name=name]').value || '').trim(),
      teacher: (aside.querySelector('[name=teacher]').value || '').trim(),
      location: (aside.querySelector('[name=location]').value || '').trim(),
      day: +aside.querySelector('[name=day]').value,
      startSlot: +aside.querySelector('[name=startSlot]').value,
      endSlot: +aside.querySelector('[name=endSlot]').value,
      weeks: weeks,
      note: (aside.querySelector('[name=note]').value || '').trim()
    };
  }

  function openForm(origin) {
    var isEdit = !!origin;
    var blank = {
      id: null, name: '', teacher: '', location: '',
      day: 1, startSlot: 1, endSlot: 2, weeks: [], note: ''
    };
    var c = origin ? U.clone(origin) : blank;

    var foot = '<button class="btn btn--ghost" data-act="cancel" type="button">取消</button>' +
      '<button class="btn btn--primary" data-act="save" type="button">' +
      (isEdit ? '保存' : '添加') + '</button>';

    var aside = DM.ui.openDrawer({
      title: isEdit ? '编辑课程' : '新建课程',
      body: tplForm(c),
      footer: foot,
      onMount: function (el) {
        var nameEl = el.querySelector('[name=name]');
        if (nameEl) nameEl.focus();
      }
    });

    aside.addEventListener('click', function (e) {
      var wk = e.target.closest('[data-wk]');
      if (wk) {
        var mode = wk.dataset.wk;
        var all = aside.querySelectorAll('.wk');
        for (var i = 0; i < all.length; i++) {
          var n = +all[i].dataset.w;
          var on = all[i].classList.contains('is-on');
          if (mode === 'all') on = true;
          else if (mode === 'none') on = false;
          else if (mode === 'odd') on = (n % 2 === 1);
          else if (mode === 'even') on = (n % 2 === 0);
          else if (mode === 'first8') on = n <= 8;
          all[i].classList.toggle('is-on', on);
        }
        return;
      }
      var chip = e.target.closest('.wk');
      if (chip) { chip.classList.toggle('is-on'); return; }

      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeDrawer(); return; }
      if (!e.target.closest('[data-act="save"]')) return;

      var data = readForm(aside, isEdit ? origin : null);
      var err = DM.logic.validateCourse(data);
      if (err) { DM.ui.toast(err); return; }

      var list = courses();
      if (isEdit) {
        for (var k = 0; k < list.length; k++) {
          if (list[k].id === origin.id) { data.id = origin.id; list[k] = data; break; }
        }
      } else {
        data.id = U.uid('c');
        list.push(data);
      }
      DM.store.save('courses');
      DM.ui.closeDrawer();
      render();

      var clash = findOverlap(data, data.id);
      if (clash) DM.ui.toast('和《' + clash.name + '》时间重叠');
      else DM.ui.toast(isEdit ? '已保存' : '已添加');
    });
  }

  function openDetail(c) {
    var foot = '<button class="btn btn--danger" data-act="del" type="button">删除</button>' +
      '<button class="btn btn--primary" data-act="edit" type="button">编辑</button>';

    var aside = DM.ui.openDrawer({ title: c.name, body: tplDetail(c), footer: foot });

    aside.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="edit"]')) {
        DM.ui.closeDrawer();
        setTimeout(function () { openForm(c); }, 200);
        return;
      }
      if (e.target.closest('[data-act="del"]')) {
        var idx = -1;
        var list = courses();
        for (var i = 0; i < list.length; i++) if (list[i].id === c.id) { idx = i; break; }
        // 走 store 的删除：会留下删除记录，云端和另一台设备也会跟着删
        var removed = DM.store.removeById('courses', c.id);
        if (!removed) return;
        DM.ui.closeDrawer();
        render();
        DM.ui.undo('已删除《' + removed.name + '》', function () {
          DM.store.restoreById('courses', removed, idx);
          render();
        });
      }
    });
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (!host) return;
    ensureWeek();
    var narrow = isNarrow();
    if (narrow) ensureDay();

    var empty = courses().length === 0;
    host.innerHTML = tplHead() + tplBanner() + tplWeekbar(viewWeek) +
      (empty
        ? '<div class="empty">还没有课。点右上角「新建课程」加一节。</div>'
        : (narrow ? tplDayView(viewWeek) : tplGrid(viewWeek)));
  }

  function mount(el) {
    host = el;
    ensureWeek();
    if (el.__dmCoursesBound) return;
    el.__dmCoursesBound = true;

    el.addEventListener('click', function (e) {
      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.dataset.act;
        if (a === 'new') { openForm(null); return; }
        if (a === 'exams') { DM.exams.open(); return; }
        if (a === 'import') { DM.sheetImport.open(); return; }
        if (a === 'prev') { viewWeek = U.clamp(viewWeek - 1, 1, 30); render(); return; }
        if (a === 'next') { viewWeek = U.clamp(viewWeek + 1, 1, 30); render(); return; }
        if (a === 'today') { viewWeek = currentWeek(); dayPinned = false; viewDay = DM.logic.dayIndex(new Date()); render(); return; }
      }
      // 手机端：点日期标签换一天
      var dayTab = e.target.closest('[data-day]');
      if (dayTab) { dayPinned = true; viewDay = +dayTab.dataset.day; render(); return; }

      var cblk = e.target.closest('.course, .dcourse');
      if (cblk) {
        for (var i = 0; i < courses().length; i++) {
          if (courses()[i].id === cblk.dataset.id) { openDetail(courses()[i]); return; }
        }
      }
    });
  }

  DM.page.courses = {
    mount: mount,
    render: render,
    unmount: function () { host = null; },
    // 给测试用
    _setWeek: function (w) { viewWeek = U.clamp(+w || 1, 1, 30); },
    _setDay: function (d) { viewDay = U.clamp(+d || 1, 1, 7); },
    _getWeek: function () { return viewWeek; },
    _getDay: function () { return viewDay; }
  };
})(window);
