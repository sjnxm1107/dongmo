/* 冬墨 · 首页
 * 只读投影：今日计划、今日课程、今日训练三张卡 + 身体数据行。
 * 卡片内只有「打勾」和「快捷记录」两处可以写。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  DM.page = DM.page || {};

  var host = null;
  var quoteOffset = 0;

  function plans() { return DM.store.get('plans'); }
  function courses() { return DM.store.get('courses'); }
  function fitness() { return DM.store.get('fitness'); }
  function bodyData() { return DM.store.get('body'); }
  function settings() { return DM.store.get('settings'); }

  function todayAll() { return DM.logic.plansOn(plans(), U.todayStr()); }
  function todayOpen() {
    return todayAll().filter(function (p) { return !p.done; });
  }
  function todayCourses() { return DM.logic.coursesOn(courses(), settings(), new Date()); }
  function workout() { return DM.logic.todayWorkout(fitness(), new Date()); }
  function checkedInToday() { return DM.logic.checkedIn(fitness().logs, U.todayStr()); }

  /* ---------------- 摘要 ---------------- */

  function summary() {
    var parts = [];
    var open = todayOpen();
    if (open.length) {
      var imp = open.filter(function (p) { return p.important; }).length;
      parts.push('今天要完成 ' + open.length + ' 件事' + (imp ? '（' + imp + ' 件要紧）' : ''));
    }
    var c = todayCourses();
    parts.push(c.length ? '有 ' + c.length + ' 节课' : '今天没课');
    var w = workout();
    if (w.rest) parts.push('今天休息');
    else parts.push('练' + (w.label || '训练'));
    return parts.join('，');
  }

  /* ---------------- 卡片 ---------------- */

  function tplPlanCard() {
    var all = todayAll();
    var open = all.filter(function (p) { return !p.done; });
    var done = all.length - open.length;
    var show = open.slice(0, 5);

    var rows = show.map(function (p) {
      return '<div class="hrow" data-id="' + U.esc(p.id) + '">' +
        '<button type="button" class="hrow__check" data-act="toggle" aria-label="完成">' +
        icon(p.important ? 'star-fill' : 'circle') + '</button>' +
        '<span class="hrow__text' + (p.important ? ' is-important' : '') + '">' + U.esc(p.text) + '</span>' +
        (p.carriedFrom ? '<span class="plan__carried">← 昨天</span>' : '') +
        '</div>';
    }).join('');

    if (!all.length) {
      rows = '<div class="empty">今天还没安排。想到一件就加一件。</div>';
    } else if (!open.length) {
      rows = '<div class="empty">今天的都做完了。</div>';
    }

    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="today">今日计划</button>' +
      '<span class="card__meta">' + done + '/' + all.length + '</span>' +
      '</div>' +
      '<div class="card__body">' + rows + '</div>' +
      '<div class="card__foot"><button type="button" class="card__more" data-go="today">全部 →</button></div>' +
      '</section>';
  }

  function tplCourseCard() {
    var list = todayCourses();
    var now = new Date();

    var rows = list.map(function (c) {
      var st = DM.logic.courseStatus(c, settings(), now);
      var time = (settings().slotTimes[c.startSlot - 1] || '');
      var state = '';
      if (st === 'now') state = '<span class="tag tag--ok">进行中</span>';
      else if (st === 'next') {
        var mins = DM.logic.minutesUntil(c, settings(), now);
        state = '<span class="tag">' + (mins >= 60 ? '还有 ' + Math.round(mins / 60) + ' 小时' : '还有 ' + mins + ' 分钟') + '</span>';
      }
      return '<div class="crow">' +
        '<span class="crow__time">' + time + '</span>' +
        '<div class="crow__main">' +
        '<div class="crow__name">' + U.esc(c.name) + '</div>' +
        '<div class="crow__meta">' + U.esc(c.location || '—') + '</div>' +
        '</div>' + state + '</div>';
    }).join('');

    if (!list.length) rows = '<div class="empty">今天没课。</div>';

    var banner = DM.logic.courseBanner(courses(), settings(), now);
    var bannerHtml = banner.state === 'none'
      ? ''
      : '<div class="card__now is-' + banner.state + '">' + U.esc(banner.text) + '</div>';

    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="courses">今日课程</button>' +
      '<span class="card__meta">' + list.length + ' 节</span>' +
      '</div>' +
      bannerHtml +
      '<div class="card__body">' + rows + '</div>' +
      '<div class="card__foot"><button type="button" class="card__more" data-go="courses">课程表 →</button></div>' +
      '</section>';
  }

  function tplFitnessCard() {
    var w = workout();
    var checked = checkedInToday();
    var logs = fitness().logs;

    if (w.rest) {
      return '<section class="card">' +
        '<div class="card__head">' +
        '<button type="button" class="card__title" data-go="fitness">今日训练</button>' +
        '<span class="card__meta">休息日</span>' +
        '</div>' +
        '<div class="card__body"><div class="empty">今天是休息日。<br>本周已练 ' +
        DM.logic.countInWeek(logs, new Date()) + ' 次。</div></div>' +
        '<div class="card__foot"><button type="button" class="card__more" data-go="fitness">训练计划 →</button></div>' +
        '</section>';
    }

    if (checked) {
      return '<section class="card">' +
        '<div class="card__head">' +
        '<button type="button" class="card__title" data-go="fitness">今日训练</button>' +
        '<span class="card__meta">' + U.esc(w.label || '训练') + '</span>' +
        '</div>' +
        '<div class="card__body"><div class="empty">今天练完了。<br>本周已练 ' +
        DM.logic.countInWeek(logs, new Date()) + ' 次。</div></div>' +
        '<div class="card__foot"><button type="button" class="btn btn--sm" data-go="fitness" data-tab="logs">查看记录</button></div>' +
        '</section>';
    }

    var exs = w.exercises.slice(0, 5).map(function (e) {
      return '<div class="xrow"><span class="xrow__name">' + U.esc(e.name) + '</span>' +
        '<span class="xrow__meta">' + e.sets + '×' + U.esc(e.reps) + '</span></div>';
    }).join('');
    var more = w.exercises.length > 5
      ? '<div class="dim" style="padding:2px 0 0">还有 ' + (w.exercises.length - 5) + ' 个</div>'
      : '';

    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="fitness">今日训练</button>' +
      '<span class="card__meta">' + U.esc(w.label || '训练') + ' · ' + w.exercises.length + ' 个动作</span>' +
      '</div>' +
      '<div class="card__body">' + exs + more + '</div>' +
      '<div class="card__foot"><button type="button" class="btn btn--sm btn--primary" data-go="fitness">去打卡</button></div>' +
      '</section>';
  }

  /* ---------------- 身体数据行 ---------------- */

  function tplBodyLine() {
    var list = bodyData();
    var last = DM.logic.bodyLast(list);
    var delta = DM.logic.bodyDelta(list);
    var series = DM.logic.bodySeries(list, 30, new Date());

    if (!last) {
      return '<div class="bodyline">' +
        '<span class="dim">还没记过体重，记一次就有曲线了</span>' +
        '<button type="button" class="btn btn--sm" data-act="add-body">记录</button>' +
        '</div>';
    }

    var arrow = delta == null ? '' : (delta > 0 ? '↑' : (delta < 0 ? '↓' : '—'));
    var cls = delta == null ? 'dim' : (delta > 0 ? 'is-up' : (delta < 0 ? 'is-down' : 'dim'));

    var g = DM.logic.chartPath(series, 90, 24, 3);
    var mini = '';
    if (g.dots.length) {
      mini = '<svg class="bodyline__spark" viewBox="0 0 90 24" preserveAspectRatio="none" role="img" aria-label="近 30 天体重">' +
        (g.dots.length > 1
          ? '<path d="' + g.line + '" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/>'
          : '') +
        '<circle cx="' + g.dots[g.dots.length - 1].x + '" cy="' + g.dots[g.dots.length - 1].y +
        '" r="2" fill="currentColor"/></svg>';
    }

    return '<div class="bodyline">' +
      '<span class="bodyline__label">体重</span>' +
      '<b class="bodyline__num">' + last.weight.toFixed(1) + '</b>' +
      '<span class="dim">kg</span>' +
      (delta == null ? '' : '<span class="' + cls + '">' + Math.abs(delta).toFixed(1) + arrow + '</span>') +
      '<span class="dim">上次 ' + last.date.slice(5).replace('-', '/') + '</span>' +
      mini +
      '<button type="button" class="btn btn--sm" data-act="add-body">记录</button>' +
      '<button type="button" class="card__more" data-go="fitness" data-tab="body">→</button>' +
      '</div>';
  }

  /* ---------------- 古诗条 ---------------- */

  function tplQuote() {
    var q = DM.logic.quoteOfDay(new Date(), quoteOffset);
    if (!q) return '';
    return '<div class="quote" data-act="next-quote" role="button" tabindex="0" title="点一下换一句">' +
      '<span class="quote__text">「' + U.esc(q.t) + '」</span>' +
      '<span class="quote__from">' + U.esc(q.a) + '《' + U.esc(q.s) + '》</span>' +
      '</div>';
  }

  /* ---------------- 考试倒计时 ---------------- */

  function tplExamCard() {
    var now = new Date();
    var up = DM.logic.examsUpcoming(DM.store.get('exams'), now);
    var next = up[0] || null;

    var head = '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="courses">考试</button>' +
      '<span class="card__meta">' + up.length + ' 场</span>' +
      '</div>';

    if (!next) {
      return '<section class="card">' + head +
        '<div class="card__body"><div class="empty">还没有考试安排。</div></div>' +
        '<div class="card__foot"><button type="button" class="card__more" data-go="courses">去加一场 →</button></div>' +
        '</section>';
    }

    var cd = DM.logic.examCountdown(next, now);
    var d = U.parseDate(next.date);
    var when = d ? (d.getMonth() + 1) + '月' + d.getDate() + '日' : next.date;

    return '<section class="card">' + head +
      '<div class="card__body">' +
      '<div class="examcd is-' + (cd ? cd.state : 'far') + '">' + U.esc(cd ? cd.text : '') + '</div>' +
      '<div class="examrow">' + when + ' ' + U.esc(next.start) + '</div>' +
      '<div class="examrow examrow--name">' + U.esc(next.course) + '</div>' +
      (next.location ? '<div class="examrow dim">' + U.esc(next.location) + '</div>' : '') +
      '</div>' +
      '<div class="card__foot"><button type="button" class="card__more" data-go="courses">全部 →</button></div>' +
      '</section>';
  }

  /* ---------------- 拾念快速记录 ---------------- */

  function tplIdeas() {
    var all = DM.store.get('ideas');
    var rows = all.slice(0, 3).map(function (it) {
      return '<div class="hidea">' +
        '<span class="hidea__time">' + U.fmtWhen(it.createdAt) + '</span>' +
        '<span class="hidea__text">' + U.esc(it.text) + '</span>' +
        '</div>';
    }).join('');

    return '<section class="card card--wide">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="ideas">拾念</button>' +
      '<span class="card__meta">' + all.length + ' 条</span>' +
      '</div>' +
      '<div class="card__body">' +
      '<form class="quick" id="quick-idea">' +
      '<input class="quick__input" id="quick-input" maxlength="500" autocomplete="off" ' +
      'placeholder="随手记一个念头，回车存下">' +
      '</form>' +
      (rows || '<div class="empty">还没有。想到什么，随手记一句。</div>') +
      '</div>' +
      '</section>';
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (!host) return;
    var now = new Date();
    host.innerHTML =
      tplQuote() +
      '<div class="home-head">' +
      '<div class="home-date">' + U.dateCN(now) + '</div>' +
      '<div class="home-sum">' + summary() + '</div>' +
      '</div>' +
      '<div class="cards">' + tplPlanCard() + tplCourseCard() + tplFitnessCard() + tplExamCard() + '</div>' +
      tplIdeas() +
      tplBodyLine();
  }

  /* ---------------- 交互 ---------------- */

  function togglePlan(id) {
    var list = plans();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id) continue;
      list[i].done = !list[i].done;
      list[i].doneAt = list[i].done ? U.nowIso() : null;
      DM.store.save('plans');
      render();
      return;
    }
  }

  function quickBody() {
    if (DM.page.fitness && DM.page.fitness._openBodyForm) {
      DM.page.fitness._openBodyForm();
      return;
    }
    DM.go('fitness');
  }

  function mount(el) {
    host = el;
    if (el.__dmHomeBound) return;   // 同一切换回来时不再重复绑定
    el.__dmHomeBound = true;

    el.addEventListener('click', function (e) {
      var goEl = e.target.closest('[data-go]');
      if (goEl) {
        var target = goEl.dataset.go;
        var wantTab = goEl.dataset.tab;
        DM.go(target);
        if (wantTab && DM.page.fitness && DM.page.fitness._setTab) {
          DM.page.fitness._setTab(wantTab);
          DM.page.fitness.render();
        }
        return;
      }

      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;

      if (actEl.dataset.act === 'next-quote') {
        quoteOffset += 1;
        render();
        return;
      }
      if (actEl.dataset.act === 'toggle') {
        var row = e.target.closest('.hrow');
        if (row) togglePlan(row.dataset.id);
        return;
      }
      if (actEl.dataset.act === 'add-body') { quickBody(); return; }
    });

    el.addEventListener('submit', function (e) {
      if (!e.target.closest('#quick-idea')) return;
      e.preventDefault();
      var inp = host.querySelector('#quick-input');
      if (DM.ideasAdd && DM.ideasAdd(inp ? inp.value : '')) {
        render();
        var next = host.querySelector('#quick-input');
        if (next) next.focus();
      }
    });
  }

  DM.page.home = {
    mount: mount,
    render: render,
    unmount: function () { host = null; },
    _summary: summary
  };
})(window);
