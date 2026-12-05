/* 冬墨 · 健身
 * 四个子视图：今日训练 / 训练计划 / 打卡记录 / 身体数据。
 * 计算全部走 DM.logic，本文件只负责渲染与交互。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var tab = 'body';          // 进来先看身体数据
  var draft = null;          // 未提交的今日打卡草稿
  var partialOk = false;     // 部分勾选时是否已提示过一次
  var bodyRange = 30;        // 30 / 90 / 0(全部)

  var METRICS = [
    ['weight', '体重', 'kg'],
    ['bodyFat', '体脂', '%'],
    ['waist', '腰围', 'cm'],
    ['hip', '臀围', 'cm'],
    ['chest', '胸围', 'cm'],
    ['arm', '臂围', 'cm']
  ];
  var metric = 'weight';

  function fitness() { return DM.store.get('fitness'); }
  function bodyData() { return DM.store.get('body'); }
  function settings() { return DM.store.get('settings'); }
  function isBlankPlan(f) {
    for (var d = 1; d <= 7; d++) {
      if (DM.logic.dayPlan(f, d).exercises.length) return false;
    }
    return true;
  }

  /* ---------------- 草稿 ---------------- */

  function ensureDraft() {
    var today = U.todayStr();
    if (draft && draft.date === today) return draft;
    var w = DM.logic.todayWorkout(fitness(), new Date());
    draft = {
      date: today,
      label: w.label,
      exercises: w.exercises.map(function (e) {
        return { name: e.name, sets: e.sets, reps: e.reps, done: false, weight: null };
      })
    };
    partialOk = false;
    return draft;
  }

  /* ---------------- 模板：外壳 ---------------- */

  function tplHead() {
    return '<div class="page__head">' +
      '<h1 class="page__title">健身</h1>' +
      '<span class="page__sub" id="fit-sub">' + tplStatLine() + '</span>' +
      '</div>';
  }

  function tplStatLine() {
    var now = new Date();
    var n = DM.logic.countInWeek(fitness().logs, now);
    var since = DM.logic.daysSinceLast(fitness().logs, now);
    var parts = ['本周 ' + n + ' 次'];
    if (since === 0) parts.push('今天练过');
    else if (since != null) parts.push('距上次 ' + since + ' 天');
    return parts.join(' · ');
  }

  function tplTabs() {
    var items = [
      ['today', '今日训练'],
      ['logs', '打卡记录'],
      ['body', '身体数据']
    ];
    return '<div class="tabs">' + items.map(function (it) {
      return '<button type="button" class="tab' + (tab === it[0] ? ' is-active' : '') +
        '" data-tab="' + it[0] + '">' + it[1] + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 计时器 ---------------- */

  var TIMER_KEY = 'dongmo:timer';

  function getTimer() {
    var raw = null;
    try { raw = localStorage.getItem(TIMER_KEY); } catch (e) { return null; }
    if (!raw) return null;
    var t = null;
    try { t = JSON.parse(raw); } catch (e) { return null; }
    if (!t || t.date !== U.todayStr()) return null;
    return t;
  }

  function startTimer() {
    var t = { date: U.todayStr(), startedAt: U.nowIso() };
    try { localStorage.setItem(TIMER_KEY, JSON.stringify(t)); } catch (e) { /* 存不下就不计时 */ }
    return t;
  }

  function clearTimer() {
    try { localStorage.removeItem(TIMER_KEY); } catch (e) { /* 忽略 */ }
  }

  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    return (h ? h + ':' : '') + U.pad2(m) + ':' + U.pad2(sec);
  }

  var tickHandle = null;
  var speaking = false;
  var speakTimer = null;

  function startTimerTick() {
    if (tickHandle) return;
    tickHandle = setInterval(function () {
      if (!host) return;
      var el = host.querySelector('#fit-timer');
      if (!el) return;
      var t = getTimer();
      if (!t) { el.textContent = ''; return; }
      el.textContent = '已练 ' + fmtClock(Date.now() - new Date(t.startedAt).getTime());
    }, 1000);
  }

  function stopTimerTick() {
    if (tickHandle) { clearInterval(tickHandle); tickHandle = null; }
  }

  /* ---------------- 今日训练 ---------------- */

  function tplToday() {
    var now = new Date();
    var f = fitness();
    var today = U.todayStr();
    var todays = DM.logic.logsOn(f.logs, today);

    if (todays.length) {
      var l = todays[todays.length - 1];
      return '<div class="fit-card">' +
        '<div class="fit-card__head"><b>今天已经练完了</b>' +
        '<span class="tag tag--ok">' + U.esc(l.label || '训练') + '</span></div>' +
        '<div class="fit-card__body"><p class="dim">' + l.exercises.length + ' 个动作' +
        (l.minutes ? ' · ' + l.minutes + ' 分钟' : '') + (l.note ? ' · ' + U.esc(l.note) : '') + '</p></div>' +
        '<div class="fit-card__foot"><button class="btn" type="button" data-act="go-logs">查看记录</button></div>' +
        '</div>';
    }

    if (isBlankPlan(f)) {
      return '<div class="fit-card"><div class="empty">还没有训练计划。<br>先定一周练什么，或者从范例改。</div>' +
        '<div class="fit-card__foot"><button class="btn btn--primary" type="button" data-act="use-demo">用范例开始</button></div></div>';
    }

    var w = DM.logic.todayWorkout(f, now);
    if (w.rest) {
      return '<div class="fit-card">' +
        '<div class="fit-card__head"><b>今天 · ' + U.weekdayCN(now) + '</b>' +
        '<span class="tag">休息日</span>' +
        '<button class="btn btn--sm" type="button" data-act="edit-plan" style="margin-left:auto">编辑计划</button>' +
        '</div>' +
        '<div class="fit-card__body"><div class="empty">今天是休息日。<br>本周已练 ' +
        DM.logic.countInWeek(f.logs, now) + ' 次。<br>' +
        '<span class="dim">想练的话，点右上角「编辑计划」，把今天改成训练日。</span>' +
        '</div></div>' +
        '</div>';
    }

    var d = ensureDraft();
    var rows = d.exercises.map(function (e, i) {
      return '<div class="ex" data-i="' + i + '">' +
        '<button type="button" class="ex__check' + (e.done ? ' is-on' : '') + '" data-act="ex-toggle">' +
        icon(e.done ? 'check-circle' : 'circle') + '</button>' +
        '<div class="ex__main"><div class="ex__name">' + U.esc(e.name) + '</div>' +
        '<div class="ex__meta">' + e.sets + ' 组 × ' + U.esc(e.reps) + '</div></div>' +
        '<input class="ex__weight" type="number" step="0.5" min="0" max="999" ' +
        'inputmode="decimal" placeholder="kg" data-act="weight" value="' +
        (e.weight == null ? '' : e.weight) + '">' +
        '</div>';
    }).join('');

    var doneCount = d.exercises.filter(function (e) { return e.done; }).length;

    var timer = getTimer();
    var timerHtml = timer
      ? '<span class="fit-timer" id="fit-timer">已练 ' +
      fmtClock(Date.now() - new Date(timer.startedAt).getTime()) + '</span>' +
      '<button class="btn btn--sm btn--ghost" type="button" data-act="stop-timer">重置</button>'
      : '<button class="btn btn--sm" type="button" data-act="start-timer">开始训练</button>';

    return '<div class="fit-card">' +
      '<div class="fit-card__head"><b>今天 · ' + U.weekdayCN(now) + '</b>' +
      '<span class="tag">' + U.esc(w.label || '训练') + '</span>' +
      '<span class="dim">' + doneCount + ' / ' + d.exercises.length + '</span>' +
      '<button class="btn btn--sm" type="button" data-act="edit-plan" style="margin-left:auto">编辑计划</button>' +
      '</div>' +
      '<div class="fit-card__body">' + rows + '</div>' +
      '<div class="fit-card__foot fit-card__foot--split">' +
      '<div class="fit-timer-box">' + timerHtml +
      '<button class="btn btn--sm" type="button" data-act="voice-test">试听</button>' +
      '<button class="btn btn--sm" type="button" data-act="speak">' +
      (speaking ? '停止播报' : '开始播报') + '</button>' +
      '</div>' +
      '<button class="btn btn--primary" type="button" data-act="finish">完成今天的训练</button>' +
      '</div>' +
      '</div>';
  }

  /* ---------------- 训练计划 ---------------- */

  function tplPlan() {
    var f = fitness();
    var rows = '';
    for (var d = 1; d <= 7; d++) {
      var day = DM.logic.dayPlan(f, d);
      var isToday = DM.logic.dayIndex(new Date()) === d;
      rows += '<div class="pday' + (isToday ? ' is-today' : '') + '" data-day="' + d + '">' +
        '<span class="pday__day">' + U.WEEK_CN[d % 7] + '</span>' +
        '<span class="pday__label">' + (day.rest ? '休息' : U.esc(day.label || '训练')) + '</span>' +
        '<span class="pday__meta">' + (day.rest ? '' : day.exercises.length + ' 个动作') + '</span>' +
        '<button class="btn btn--sm" type="button" data-act="edit-day">编辑</button>' +
        '</div>';
    }
    return '<div class="fit-card"><div class="fit-card__body">' + rows + '</div></div>';
  }

  /** 训练计划总览：列出七天，点一天去改 */
  function openPlanEditor() {
    var f = fitness();
    var names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

    var rows = names.map(function (name, i) {
      var d = (f.weekPlan && f.weekPlan[i + 1]) || { rest: true, exercises: [] };
      var count = d.exercises ? d.exercises.length : 0;
      var text = d.rest ? '休息' : ((d.label || '训练') + ' · ' + count + ' 个动作');
      return '<button type="button" class="planrow" data-day="' + (i + 1) + '">' +
        '<span class="planrow__day">' + name + '</span>' +
        '<span class="planrow__text' + (d.rest ? ' dim' : '') + '">' + U.esc(text) + '</span>' +
        '<span class="planrow__more">改 →</span>' +
        '</button>';
    }).join('');

    var box = DM.ui.openModal({
      title: '训练计划',
      body: '<p class="dim" style="margin-bottom:10px;font-size:12.5px">点一天改那天的动作。</p>' +
        '<div class="planlist">' + rows + '</div>',
      footer: '<button class="btn btn--ghost" type="button" data-act="close">关闭</button>'
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="close"]')) { DM.ui.closeModal(); return; }
      var btn = e.target.closest('[data-day]');
      if (btn) {
        DM.ui.closeModal();
        setTimeout(function () { openDayEditor(+btn.dataset.day); }, 200);
      }
    });
  }

  function openDayEditor(dayIdx) {
    var f = fitness();
    var day = DM.logic.dayPlan(f, dayIdx);
    var ex = day.exercises.map(function (e) {
      return { name: e.name, sets: e.sets, reps: e.reps };
    });

    function exRow(e, i) {
      return '<div class="exrow" data-i="' + i + '">' +
        '<input class="input exrow__name" maxlength="20" placeholder="动作名" value="' + U.esc(e.name) + '">' +
        '<input class="input exrow__sets" type="number" min="1" max="20" value="' + e.sets + '">' +
        '<input class="input exrow__reps" maxlength="12" placeholder="次数" value="' + U.esc(e.reps) + '">' +
        '<button type="button" class="icon-btn" data-act="del-ex">' + icon('trash') + '</button>' +
        '</div>';
    }

    var body = '<div class="field"><label class="field__label" for="dlabel">部位 / 主题</label>' +
      '<input class="input" id="dlabel" maxlength="10" value="' + U.esc(day.label) + '" placeholder="例如 推、拉、腿"></div>' +
      '<label class="check" style="margin-bottom:12px">' +
      '<input type="checkbox" id="drest"' + (day.rest ? ' checked' : '') + '> 这天休息</label>' +
      '<div class="field"><span class="field__label">动作</span>' +
      '<div id="exlist">' + ex.map(exRow).join('') + '</div>' +
      '<button type="button" class="btn btn--sm" data-act="add-ex" style="margin-top:8px">' + icon('plus') + '添加动作</button>' +
      '</div>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="save-day">保存</button>';

    var aside = DM.ui.openDrawer({
      title: U.WEEK_CN[dayIdx % 7] + ' · 训练计划',
      body: body,
      footer: foot
    });

    aside.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="add-ex"]')) {
        var list = aside.querySelector('#exlist');
        var div = document.createElement('div');
        div.className = 'exrow';
        div.innerHTML = '<input class="input exrow__name" maxlength="20" placeholder="动作名">' +
          '<input class="input exrow__sets" type="number" min="1" max="20" value="3">' +
          '<input class="input exrow__reps" maxlength="12" placeholder="次数" value="10">' +
          '<button type="button" class="icon-btn" data-act="del-ex">' + icon('trash') + '</button>';
        list.appendChild(div);
        return;
      }
      if (e.target.closest('[data-act="del-ex"]')) {
        var row = e.target.closest('.exrow');
        if (row) row.parentNode.removeChild(row);
        return;
      }
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeDrawer(); return; }
      if (!e.target.closest('[data-act="save-day"]')) return;

      var name = (aside.querySelector('#dlabel').value || '').trim();
      var rest = aside.querySelector('#drest').checked;
      var rowsEl = aside.querySelectorAll('.exrow');
      var list = [];
      for (var i = 0; i < rowsEl.length; i++) {
        var n = (rowsEl[i].querySelector('.exrow__name').value || '').trim();
        if (!n) continue;
        list.push({
          name: n.slice(0, 20),
          sets: U.clamp(parseInt(rowsEl[i].querySelector('.exrow__sets').value, 10) || 3, 1, 20),
          reps: (rowsEl[i].querySelector('.exrow__reps').value || '10').trim().slice(0, 12) || '10'
        });
      }
      if (!rest && !list.length) { DM.ui.toast('不是休息日的话，至少加一个动作'); return; }

      fitness().weekPlan[dayIdx] = {
        label: name.slice(0, 10),
        rest: rest || !list.length,
        exercises: list
      };
      DM.store.save('fitness');
      draft = null;
      DM.ui.closeDrawer();
      render();
      DM.ui.toast('已保存');
    });
  }

  /** 删一条打卡记录，5 秒内可撤销 */
  function removeLog(id) {
    var list = fitness().logs;
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { idx = i; break; }
    if (idx < 0) return;

    var removed = list.splice(idx, 1)[0];
    DM.store.save('fitness');
    render();

    DM.ui.undo('已删除这次记录', function () {
      fitness().logs.splice(idx, 0, removed);
      DM.store.save('fitness');
      render();
    });
  }

  /* ---------------- 打卡记录 ---------------- */

  function tplLogs() {
    var logs = fitness().logs.slice().sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    if (!logs.length) {
      return '<div class="fit-card"><div class="empty">还没有记录。练完一次就有了。</div></div>';
    }

    var rows = logs.map(function (l) {
      var dt = U.parseDate(l.date);
      var detail = l.exercises.map(function (e) {
        return '<div class="logex"><span>' + U.esc(e.name) + '</span>' +
          '<span class="dim">' + e.sets + '×' + U.esc(e.reps) + '</span>' +
          '<span>' + (e.weight == null ? '—' : e.weight + ' kg') + '</span>' +
          (e.done ? '<span class="tag tag--ok">已做</span>' : '<span class="tag">未做</span>') +
          '</div>';
      }).join('');

      return '<div class="log" data-id="' + U.esc(l.id) + '">' +
        '<div class="log__head">' +
        '<b>' + U.esc(l.date.slice(5).replace('-', '/')) + '</b>' +
        '<span class="dim">' + U.weekdayCN(dt) + '</span>' +
        '<span>' + U.esc(l.label || '训练') + '</span>' +
        '<span class="dim">' + l.exercises.length + ' 个动作</span>' +
        (l.minutes ? '<span class="dim">' + l.minutes + ' 分钟</span>' : '') +
        '<button class="log__del" type="button" data-act="del-log" aria-label="删除这次记录" title="删除">' +
        icon('x') + '</button>' +
        '</div>' +
        '<div class="log__body">' + detail +
        (l.note ? '<p class="dim" style="margin-top:8px">' + U.esc(l.note) + '</p>' : '') +
        '</div></div>';
    }).join('');

    var series = DM.logic.durationSeries(fitness().logs);
    var chart = '';
    if (series.length > 1) {
      var gd = DM.logic.chartPath(series.map(function (s) {
        return { date: s.date, value: s.minutes };
      }), 600, 120, 16);
      chart = '<div class="chart-block">' +
        '<div class="chart-block__title">每次训练时长（分钟）</div>' +
        '<svg class="chart chart--sm" viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="训练时长">' +
        '<path d="' + gd.line + '" fill="none" stroke="currentColor" stroke-width="2" ' +
        'vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>' +
        gd.dots.map(function (d) {
          return '<circle cx="' + d.x + '" cy="' + d.y + '" r="2.6" fill="currentColor"/>';
        }).join('') +
        '</svg>' +
        '<div class="dim" style="font-size:12.5px">最近一次 ' + series[series.length - 1].minutes + ' 分钟 · ' +
        series[series.length - 1].date.slice(5).replace('-', '/') + '</div>' +
        '</div>';
    } else if (series.length === 1) {
      chart = '<div class="chart-block">' +
        '<div class="chart-block__title">每次训练时长（分钟）</div>' +
        '<p class="dim">目前只有 1 次有时长的记录，再练一次就有折线了。</p></div>';
    }

    var now = new Date();
    return '<div class="fit-card"><div class="fit-card__body">' + chart + rows + '</div>' +
      '<div class="fit-card__foot"><span class="dim">' + tplStatLine() + '</span></div></div>';
  }

  /* ---------------- 身体数据 ---------------- */

  function tplBody() {
    try {
      return buildBody();
    } catch (e) {
      return '<div class="fit-card"><div class="empty">身体数据这块出错了：' +
        U.esc(String((e && e.message) || e)) + '</div></div>';
    }
  }

  function buildBody() {
    var list = bodyData();
    var st = settings();
    var last = DM.logic.bodyLast(list);

    // 四项：[字段, 名称, 单位, 卡片位置(%), 连线起点 x(%), 连线起点 y(%)]
    var CARDS = [
      ['bodyFat', '体脂', '%', 8, 56, 12],
      ['arm', '臂围', 'cm', 30, 66, 32],
      ['waist', '腰围', 'cm', 46, 64, 44],
      ['hip', '臀围', 'cm', 62, 64, 53]
    ];

    function valOf(key) {
      if (!last) return null;
      if (key === 'bodyFat') return DM.logic.bodyFatOf(last.weight, st.height, st.age, st.sex);
      return last[key] == null ? null : Math.round(last[key] * 10) / 10;
    }

    var cards = CARDS.map(function (c) {
      var v = valOf(c[0]);
      return '<div class="bcard" style="top:' + c[3] + '%">' +
        '<span class="bcard__name">' + c[1] + '</span>' +
        '<b class="bcard__val">' + (v == null ? '—' : v) + '</b>' +
        '<span class="bcard__unit">' + c[2] + '</span>' +
        '</div>';
    }).join('');

    var lines = CARDS.map(function (c, i) {
      return '<line class="bmap__line" x1="' + c[4] + '" y1="' + c[5] +
        '" x2="77" y2="' + (c[3] + 3.3) + '" style="animation-delay:' + (0.25 + i * 0.08) + 's"/>';
    }).join('');

    var info = '身高 ' + st.height + ' cm · 年龄 ' + st.age +
      (last ? ' · 体重 ' + last.weight.toFixed(1) + ' kg' : '');

    return '<div class="fit-card"><div class="fit-card__body">' +
      '<div class="bmwrap">' +
      '<img class="bmwrap__img" src="assets/body.png" alt="身体部位示意图">' +
      '<svg class="bmwrap__lines" viewBox="0 0 100 100" preserveAspectRatio="none">' + lines + '</svg>' +
      '<div class="bmwrap__cards">' + cards + '</div>' +
      '</div>' +
      '<p class="dim bmwrap__info">' + U.esc(info) + '</p>' +
      '</div>' +
      '<div class="fit-card__foot">' +
      '<button class="btn btn--sm" type="button" data-act="add-body">' + icon('plus') + '记录一次</button>' +
      '</div></div>';
  }

  /** 从身体数据页开练：休息日引导去编辑计划，否则确认后计时 + 播报 */
  function startWorkoutFromBody() {
    var w = DM.logic.todayWorkout(fitness(), new Date());
    var hasEx = w.exercises && w.exercises.length;
    var rest = w.rest || !hasEx;

    DM.ui.confirm({
      title: '开始训练',
      text: rest
        ? '今天是休息日，没有安排动作。要打开训练计划加一组吗？'
        : '今天练「' + (w.label || '训练') + '」，共 ' + w.exercises.length +
        ' 个动作。开始后自动计时并语音播报。',
      okText: rest ? '去编辑计划' : '开始'
    }).then(function (ok) {
      if (!ok) return;
      if (rest) { openPlanEditor(); return; }

      tab = 'today';
      startTimer();
      render();
      speakWorkout();
      DM.ui.toast('开始训练');
    });
  }

  function openBodyForm() {
    var last = DM.logic.bodyLast(bodyData());
    var today = U.todayStr();
    var existing = null;
    for (var i = 0; i < bodyData().length; i++) {
      if (bodyData()[i].date === today) { existing = bodyData()[i]; break; }
    }
    var v = existing || last || {};

    var body = '<div class="row">' +
      '<div class="field"><label class="field__label" for="bdate">日期</label>' +
      '<input class="input" type="date" id="bdate" value="' + today + '"></div>' +
      '<div class="field"><label class="field__label" for="bweight">体重 (kg)</label>' +
      '<input class="input" type="number" step="0.1" id="bweight" value="' +
      (v.weight != null ? v.weight : '') + '" placeholder="68.4"></div>' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="bwaist">腰围</label>' +
      '<input class="input" type="number" step="0.1" id="bwaist" value="' +
      (v.waist != null ? v.waist : '') + '"></div>' +
      '<div class="field"><label class="field__label" for="bhip">臀围</label>' +
      '<input class="input" type="number" step="0.1" id="bhip" value="' +
      (v.hip != null ? v.hip : '') + '"></div>' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="bchest">胸围</label>' +
      '<input class="input" type="number" step="0.1" id="bchest" value="' +
      (v.chest != null ? v.chest : '') + '"></div>' +
      '<div class="field"><label class="field__label" for="barm">臂围</label>' +
      '<input class="input" type="number" step="0.1" id="barm" value="' +
      (v.arm != null ? v.arm : '') + '"></div>' +
      '</div>' +
      '<div class="field"><label class="field__label" for="bnote">备注</label>' +
      '<input class="input" id="bnote" maxlength="50" value="' + U.esc(v.note || '') + '"></div>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="save-body">保存</button>';

    var box = DM.ui.openModal({ title: '记录体重', body: body, footer: foot });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (!e.target.closest('[data-act="save-body"]')) return;

      var date = box.querySelector('#bdate').value || today;
      var w = parseFloat(box.querySelector('#bweight').value);
      if (!isFinite(w) || w <= 0) { DM.ui.toast('体重填一个正数'); return; }

      function num(sel) {
        var v = parseFloat(box.querySelector(sel).value);
        return isFinite(v) ? Math.round(v * 10) / 10 : null;
      }

      var item = {
        id: U.uid('b'),
        date: date,
        weight: Math.round(w * 10) / 10,
        waist: num('#bwaist'),
        hip: num('#bhip'),
        chest: num('#bchest'),
        arm: num('#barm'),
        note: (box.querySelector('#bnote').value || '').trim().slice(0, 50)
      };

      var list = bodyData();
      var idx = -1;
      for (var i = 0; i < list.length; i++) if (list[i].date === date) { idx = i; break; }
      if (idx >= 0) { item.id = list[idx].id; list[idx] = item; }
      else list.push(item);

      DM.store.save('body');
      DM.ui.closeModal();
      render();
      DM.ui.toast(idx >= 0 ? '已更新今天的记录' : '已记录');
    });
  }

  /* ---------------- 打卡动作 ---------------- */

  function finishWorkout() {
    var d = ensureDraft();
    var unchecked = d.exercises.filter(function (e) { return !e.done; }).length;

    if (unchecked > 0 && !partialOk) {
      partialOk = true;
      DM.ui.toast('还有 ' + unchecked + ' 个没勾，再点一次仍然记录');
      return;
    }

    var t = getTimer();
    var guess = t
      ? Math.max(1, Math.round((Date.now() - new Date(t.startedAt).getTime()) / 60000))
      : null;
    openFinishForm(d, guess);
  }

  /** 完成时弹一层：时长可以改，备注在这里填 */
  function openFinishForm(d, guess) {
    var checked = d.exercises.filter(function (e) { return e.done; }).length;

    var body = '<p class="modal__text" style="margin-bottom:12px">' +
      U.esc(d.label || '训练') + ' · ' + checked + ' / ' + d.exercises.length + ' 个动作已勾。</p>' +
      '<div class="field"><label class="field__label" for="f-min">练了多久（分钟）</label>' +
      '<input class="input" type="number" id="f-min" min="1" max="600" value="' +
      (guess == null ? '' : guess) + '" placeholder="可以不填"></div>' +
      '<div class="field"><label class="field__label" for="f-note">备注</label>' +
      '<input class="input" id="f-note" maxlength="100" placeholder="重量、感觉、哪里不舒服…"></div>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="save">记下</button>';

    var box = DM.ui.openModal({ title: '完成今天的训练', body: body, footer: foot });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (!e.target.closest('[data-act="save"]')) return;

      var mins = parseInt(box.querySelector('#f-min').value, 10);
      if (!isFinite(mins) || mins <= 0) mins = null;
      else mins = Math.min(600, mins);
      var note = String(box.querySelector('#f-note').value || '').trim().slice(0, 100);

      saveWorkout(d, mins, note);
      clearTimer();
      DM.ui.closeModal();
      render();
      DM.ui.toast(mins ? '记下了 · ' + mins + ' 分钟' : '记下了');
    });
  }

  function saveWorkout(d, minutes, note) {
    var now = new Date();
    fitness().logs.push({
      id: U.uid('l'),
      date: d.date,
      weekday: DM.logic.dayIndex(now),
      label: d.label || DM.logic.todayWorkout(fitness(), now).label,
      exercises: d.exercises.map(function (e) {
        return { name: e.name, sets: e.sets, reps: e.reps, done: !!e.done, weight: e.weight };
      }),
      minutes: minutes,
      note: note,
      completedAt: U.nowIso()
    });
    DM.store.save('fitness');
    draft = null;
    partialOk = false;
  }

  function useDemo() {
    var demo = {
      1: { label: '推', rest: false, exercises: [
        { name: '卧推', sets: 4, reps: '8' },
        { name: '上斜哑铃卧推', sets: 3, reps: '10' },
        { name: '侧平举', sets: 3, reps: '15' },
        { name: '三头下压', sets: 3, reps: '12' }
      ] },
      3: { label: '拉', rest: false, exercises: [
        { name: '引体向上', sets: 4, reps: '6' },
        { name: '杠铃划船', sets: 4, reps: '8' },
        { name: '面拉', sets: 3, reps: '15' },
        { name: '弯举', sets: 3, reps: '12' }
      ] },
      4: { label: '腿', rest: false, exercises: [
        { name: '深蹲', sets: 4, reps: '8' },
        { name: '腿举', sets: 3, reps: '12' },
        { name: '罗马尼亚硬拉', sets: 3, reps: '10' },
        { name: '提踵', sets: 3, reps: '15' }
      ] }
    };
    var f = fitness();
    Object.keys(demo).forEach(function (k) { f.weekPlan[k] = demo[k]; });
    DM.store.save('fitness');
    draft = null;
    DM.ui.toast('范例已写入，可以自己改');
    render();
  }

  /* ---------------- 渲染 ---------------- */

  function renderTab() {
    if (tab === 'today') return tplToday();
    if (tab === 'plan') return tplPlan();
    if (tab === 'logs') return tplLogs();
    return tplBody();
  }

  function render() {
    if (!host) return;
    if (tab === 'plan') tab = 'today';   // 训练计划 tab 已移除
    host.innerHTML = tplHead() + tplTabs() + '<div class="fit-body">' + renderTab() + '</div>' +
      '<button class="fab-start" type="button" data-act="start-workout">开始训练</button>';
  }

  /* ---------------- 语音播报 ---------------- */

  /** 看看这台机器有没有可用的中文语音 */
  function voiceInfo() {
    var synth = window.speechSynthesis;
    if (!synth) return { ok: false, text: '这个浏览器不支持语音合成' };

    var vs = [];
    try { vs = synth.getVoices() || []; } catch (e) { vs = []; }

    var zh = vs.filter(function (v) {
      return (/^zh/i).test(v.lang || '') || /Chinese|中文|普通话/i.test(v.name || '');
    });

    if (!zh.length) {
      return { ok: false, text: '系统里没找到中文语音（一共 ' + vs.length + ' 个语音）' };
    }
    return { ok: true, text: '语音可用：' + zh[0].name + '（共 ' + vs.length + ' 个语音）' };
  }

  /** 试听：说一句短话，同时把语音情况告诉你 */
  function voiceTest() {
    var info = voiceInfo();
    DM.ui.toast(info.text);
    if (!info.ok) return;

    var synth = window.speechSynthesis;
    synth.cancel();
    var u = new SpeechSynthesisUtterance('测试语音，一二三四五');
    u.lang = 'zh-CN';
    u.rate = 1;
    try { synth.speak(u); } catch (e) { /* 忽略 */ }
  }

  function stopSpeak(quiet) {
    if (speakTimer) { clearTimeout(speakTimer); speakTimer = null; }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    speaking = false;
    if (!quiet) render();
  }

  function speakWorkout() {
    if (!('speechSynthesis' in window)) { DM.ui.toast('这个浏览器不支持语音播报'); return; }

    if (speaking) { stopSpeak(); DM.ui.toast('播报停了'); return; }

    var w = DM.logic.todayWorkout(fitness(), new Date());
    if (w.rest) { DM.ui.toast('今天是休息日'); return; }

    var exs = w.exercises || [];
    if (!exs.length) { DM.ui.toast('今天没有动作'); return; }

    var synth = window.speechSynthesis;
    var steps = [];

    exs.forEach(function (e) {
      var per = Math.max(1, Number(e.per) || 3);
      var sets = Math.max(1, Number(e.sets) || 3);
      var reps = parseInt(e.reps, 10) || 10;
      var total = sets * reps;

      steps.push({ text: '目前的项目为' + e.name + '，五秒后开始', gap: 2400 });
      for (var i = 5; i >= 1; i--) steps.push({ text: String(i), gap: 1000 });
      steps.push({ text: '开始', gap: 900 });
      for (var j = 1; j <= total; j++) steps.push({ text: String(j), gap: per * 1000 });
      steps.push({ text: e.name + '完成', gap: 1400 });
    });

    steps.push({ text: '今天的训练结束', gap: 1200 });

    speaking = true;
    render();

    function run(i) {
      if (!speaking || i >= steps.length) {
        speaking = false;
        speakTimer = null;
        if (host) render();
        return;
      }
      var st = steps[i];
      var u = new SpeechSynthesisUtterance(st.text);
      u.lang = 'zh-CN';
      u.rate = 1.15;
      try { synth.speak(u); } catch (err) { /* 播报失败不影响节奏 */ }
      speakTimer = setTimeout(function () { run(i + 1); }, st.gap);
    }

    run(0);
  }

  /* ---------------- 生命周期 ---------------- */

  function mount(el) {
    host = el;
    tab = 'body';           // 每次进来先看身体数据
    if (el.__dmFitnessBound) return;
    el.__dmFitnessBound = true;

    el.addEventListener('click', function (e) {
      var tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        tab = tabBtn.dataset.tab;
        render();
        return;
      }

      var metricBtn = e.target.closest('[data-metric]');
      if (metricBtn) { metric = metricBtn.dataset.metric; render(); return; }

      var rangeBtn = e.target.closest('[data-range]');
      if (rangeBtn) { bodyRange = +rangeBtn.dataset.range; render(); return; }

      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      var act = actEl.dataset.act;

      if (act === 'ex-toggle') {
        var row = e.target.closest('.ex');
        var i = +row.dataset.i;
        var d = ensureDraft();
        if (d.exercises[i]) {
          d.exercises[i].done = !d.exercises[i].done;
          render();
        }
        return;
      }
      if (act === 'finish') { finishWorkout(); return; }
      if (act === 'speak') { speakWorkout(); return; }
      if (act === 'voice-test') { voiceTest(); return; }
      if (act === 'del-log') {
        var logEl = e.target.closest('.log');
        if (logEl) removeLog(logEl.dataset.id);
        return;
      }
      if (act === 'start-workout') { startWorkoutFromBody(); return; }
      if (act === 'edit-plan') { openPlanEditor(); return; }
      if (act === 'start-timer') { startTimer(); render(); startTimerTick(); return; }
      if (act === 'stop-timer') { clearTimer(); render(); return; }
      if (act === 'use-demo') { useDemo(); return; }
      if (act === 'go-logs') { tab = 'logs'; render(); return; }
      if (act === 'edit-day') {
        var pday = e.target.closest('.pday');
        openDayEditor(+pday.dataset.day);
        return;
      }
      if (act === 'add-body') { openBodyForm(); return; }
    });

    host.addEventListener('input', function (e) {
      if (!e.target.classList.contains('ex__weight')) return;
      var row = e.target.closest('.ex');
      var i = +row.dataset.i;
      var d = ensureDraft();
      if (!d.exercises[i]) return;
      var v = parseFloat(e.target.value);
      d.exercises[i].weight = isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null;
    });

    startTimerTick();
  }

  DM.page.fitness = {
    mount: mount,
    render: render,
    unmount: function () { host = null; stopTimerTick(); stopSpeak(true); },
    // 给测试用
    _setTab: function (t) { tab = t; },
    _tab: function () { return tab; },
    _resetDraft: function () { draft = null; partialOk = false; },
    _openBodyForm: openBodyForm
  };
})(window);
