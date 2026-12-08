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
  var quoteIndex = null;      // 本次打开页面取到的句子；切回首页不变，点一下才换
  var QUOTE_KEY = 'dongmo:lastquote';

  function plans() { return DM.store.get('plans'); }
  function courses() { return DM.store.get('courses'); }
  function fitness() { return DM.store.get('fitness'); }
  function bodyData() { return DM.store.get('body'); }
  function settings() { return DM.store.get('settings'); }

  function todayAll() { return DM.logic.plansOn(plans(), U.todayStr()); }
  function todayOpen() {
    return todayAll().filter(function (p) { return !DM.logic.planDone(p); });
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

  function hrow(p) {
    var done = DM.logic.planDone(p);
    var prog = '';
    if (p.target && p.target.total > 0) {
      prog = '<span class="hrow__prog">' + p.target.cur + '/' + p.target.total + '</span>';
    }
    var star = p.important ? '<span class="hrow__star">' + icon('star-fill') + '</span>' : '';

    return '<div class="hrow' + (done ? ' is-done' : '') + '" data-id="' + U.esc(p.id) + '" title="点一下打勾">' +
      star +
      '<span class="hrow__text"><span class="strike">' + U.esc(p.text) + '</span></span>' +
      prog +
      (p.carriedFrom ? '<span class="plan__carried">← 昨天</span>' : '') +
      '</div>';
  }

  function tplPlanCard() {
    var all = todayAll();
    var open = all.filter(function (p) { return !DM.logic.planDone(p); });
    var doneCount = all.length - open.length;
    var lg = DM.logic.longPlans(plans()).filter(function (p) { return !DM.logic.planDone(p); });

    var rows = open.slice(0, 5).map(hrow).join('');
    if (!rows) {
      rows = all.length
        ? '<div class="empty">今天的都做完了。</div>'
        : '<div class="empty">今天还没安排。</div>';
    }

    var lgHtml = '';
    if (lg.length) {
      lgHtml = '<div class="hsep">长期</div>' + lg.slice(0, 3).map(hrow).join('') +
        (lg.length > 3
          ? '<div class="dim" style="padding:2px 0 0">还有 ' + (lg.length - 3) + ' 条</div>'
          : '');
    }

    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="today">我的计划</button>' +
      '<span class="card__meta">' + doneCount + '/' + all.length + '</span>' +
      '</div>' +
      '<div class="card__body">' + rows + lgHtml + '</div>' +
      '<div class="card__foot"><button type="button" class="card__more" data-go="today">全部 →</button></div>' +
      '</section>';
  }

  function tplCourseCard() {
    var list = todayCourses();
    var now = new Date();
    var st = settings();

    // 已经上完的课不再占首页的位置（课程表页里还看得到）
    var open = list.filter(function (c) {
      return DM.logic.courseStatus(c, st, now) !== 'done';
    });

    var rows = open.map(function (c) {
      var status = DM.logic.courseStatus(c, st, now);
      var span = DM.logic.courseSpan(c, st);
      var time = span ? U.minToHHMM(span.start) : '';
      var state = '';
      if (status === 'now') {
        state = '<span class="tag tag--ok">进行中</span>';
      } else {
        var mins = DM.logic.minutesUntil(c, st, now);
        if (mins > 0) {
          state = '<span class="tag">' +
            (mins >= 60 ? '还有 ' + Math.round(mins / 60) + ' 小时' : '还有 ' + mins + ' 分钟') +
            '</span>';
        }
      }
      return '<div class="crow">' +
        '<span class="crow__time">' + time + '</span>' +
        '<div class="crow__main">' +
        '<div class="crow__name">' + U.esc(c.name) + '</div>' +
        '<div class="crow__meta">' + U.esc(c.location || '—') + '</div>' +
        '</div>' + state + '</div>';
    }).join('');

    if (!open.length) {
      rows = list.length
        ? '<div class="empty">今天的课上完了。</div>'
        : '<div class="empty">今天没课。</div>';
    }

    // 横幅只在真的「正在上」时出现。「下一节」列表里已经写清楚了，
    // 两处都说同一节课，看着就像重复。
    var banner = DM.logic.courseBanner(courses(), st, now);
    var bannerHtml = banner.state === 'now'
      ? '<div class="card__now is-now">' + U.esc(banner.text) + '</div>'
      : '';

    var headMeta = list.length
      ? (open.length ? open.length + ' 节' : '已上完')
      : '没课';

    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="courses">今日课程</button>' +
      '<span class="card__meta">' + headMeta + '</span>' +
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

    // 今天最后一次打卡，用来显示练了多久
    var lastLog = null;
    var today = U.todayStr();
    for (var li = logs.length - 1; li >= 0; li--) {
      if (logs[li].date === today) { lastLog = logs[li]; break; }
    }

    if (w.rest) {
      return '<section class="card">' +
        '<div class="card__head">' +
        '<button type="button" class="card__title" data-go="fitness">今日训练</button>' +
        '<span class="card__meta">休息日</span>' +
        '</div>' +
        '<div class="card__body"><div class="empty">今天是休息日。<br>本周已练 ' +
        DM.logic.countInWeek(logs, new Date()) + ' 次。</div></div>' +
        '<div class="card__foot"><button type="button" class="card__more" data-go="fitness" data-plan="1">训练计划 →</button></div>' +
        '</section>';
    }

    if (checked) {
      return '<section class="card">' +
        '<div class="card__head">' +
        '<button type="button" class="card__title" data-go="fitness">今日训练</button>' +
        '<span class="card__meta">' + U.esc(w.label || '训练') + '</span>' +
        '</div>' +
        '<div class="card__body"><div class="empty">今天练完了。' +
        (lastLog && lastLog.minutes ? '<br>练了 ' + lastLog.minutes + ' 分钟' : '') +
        '<br>本周已练 ' + DM.logic.countInWeek(logs, new Date()) + ' 次。</div></div>' +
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
      '<div class="card__foot"><button type="button" class="btn btn--sm btn--primary" data-go="fitness" data-tab="today">去打卡</button></div>' +
      '</section>';
  }

  /* ---------------- 体重趋势 ---------------- */

  function tplWeightCard() {
    var list = bodyData();
    var last = DM.logic.bodyLast(list);
    var delta = DM.logic.bodyDelta(list);
    var series = DM.logic.bodySeries(list, 30, new Date());

    var head = '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="fitness" data-tab="body">体重趋势</button>' +
      '<span class="card__meta">近 30 天</span>' +
      '</div>';

    if (!last) {
      return '<section class="card">' + head +
        '<div class="card__body"><div class="empty">还没记过体重。</div></div>' +
        '<div class="card__foot"><button type="button" class="card__more" data-act="add-body">记录一次 →</button></div>' +
        '</section>';
    }

    var arrow = delta == null ? '' : (delta > 0 ? '↑' : (delta < 0 ? '↓' : ''));
    var cls = delta == null ? 'dim' : (delta > 0 ? 'is-up' : (delta < 0 ? 'is-down' : 'dim'));

    var g = DM.logic.chartPath(series, 300, 64, 8);
    var svg = '';
    if (g.dots.length) {
      var lastDot = g.dots[g.dots.length - 1];
      svg = '<svg class="wchart" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="近 30 天体重">' +
        (g.dots.length > 1
          ? '<path d="' + g.line + '" fill="none" stroke="currentColor" stroke-width="2" ' +
          'vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>'
          : '') +
        '<circle cx="' + lastDot.x + '" cy="' + lastDot.y + '" r="3.5" fill="currentColor"/>' +
        '</svg>';
    }

    return '<section class="card">' + head +
      '<div class="card__body">' +
      '<div class="wrow">' +
      '<b class="wnum">' + last.weight.toFixed(1) + '</b>' +
      '<span class="wunit">kg</span>' +
      (delta == null ? '' : '<span class="' + cls + ' wdelta">' +
        (delta === 0 ? '—' : arrow + Math.abs(delta).toFixed(1)) + '</span>') +
      '<span class="dim wdate">' + last.date.slice(5).replace('-', '/') + '</span>' +
      '</div>' +
      svg +
      '</div>' +
      '<div class="card__foot">' +
      '<button type="button" class="card__more" data-act="add-body">记录一次 →</button>' +
      '</div>' +
      '</section>';
  }

  /* ---------------- 日期块 ---------------- */

  function tplDateBlock() {
    var now = new Date();
    var lunar = (DM.lunar && DM.lunar.text) ? DM.lunar.text(now) : '';
    var st = DM.store.get('settings');
    var week = U.weekOf(now, st.termStart);
    var weekTxt = (week >= 1 && week <= 30) ? ' · 第 ' + week + ' 周' : '';
    return '<div class="hdate">' +
      '<div class="hdate__day">' + (now.getMonth() + 1) + '月' + now.getDate() + '日</div>' +
      '<div class="hdate__sub">' + U.weekdayCN(now) + (lunar ? ' · ' + lunar : '') +
      (weekTxt ? '<b class="hdate__week">第 ' + week + ' 周</b>' : '') +
      '</div>' +
      '</div>';
  }

  /**
   * 手机端日期右边那块方图位。
   * 图是 assets/mascot.png（已经抠掉白底的那张立绘）；换图只改下面这一个 src。
   */
  function tplBrandSlot() {
    return '<div class="hbrand"><img class="hbrand__img" src="assets/mascot.png" alt=""></div>';
  }

  /** 今天怎么样，单独一块 */
  function tplDaySummary() {
    return '<div class="hsum">' + summary() + '</div>';
  }

  /* ---------------- DeepSeek 谷峰期 ---------------- */

  /** 一行小条：现在是低谷还是高峰、多久后切换。点一下看规则。 */
  function tplPriceBar() {
    if (!DM.price) return '';
    var d = DM.price.describe(new Date());
    return '<button type="button" class="pricebar' + (d.phase === 'peak' ? ' is-peak' : '') +
      '" data-act="price-tip" title="点一下看计费规则">' +
      '<span class="pricebar__dot"></span>' +
      '<b>DeepSeek ' + U.esc(d.text) + '</b>' +
      '<span class="pricebar__note">' + U.esc(d.note) + '</span>' +
      '</button>';
  }

  var priceTimer = null;

  /** 每 30 秒换一次那张小条的文字（跨过切换点时自己会变） */
  function refreshPrice() {
    if (!host) return;
    var el = host.querySelector('.pricebar');
    if (!el) return;
    var box = document.createElement('div');
    box.innerHTML = tplPriceBar();
    var next = box.firstElementChild;
    if (next && el.parentNode) el.parentNode.replaceChild(next, el);
  }

  function startPriceTick() {
    if (priceTimer) return;
    priceTimer = setInterval(refreshPrice, 30000);
  }

  function stopPriceTick() {
    if (priceTimer) { clearInterval(priceTimer); priceTimer = null; }
  }

  /* ---------------- 古诗条 ---------------- */

  function readLastQuote() {
    try {
      var v = parseInt(localStorage.getItem(QUOTE_KEY), 10);
      return isFinite(v) && v >= 0 ? v : -1;
    } catch (e) { return -1; }
  }

  function saveLastQuote(i) {
    try { localStorage.setItem(QUOTE_KEY, String(i)); } catch (e) { /* 存不下就算了 */ }
  }

  /** 每次打开页面取一句随机的；同一次打开里不换（切走再回来还是这句） */
  function currentQuote() {
    var list = (DM.quotes && DM.quotes.list) || [];
    if (!list.length) return null;
    if (quoteIndex == null || !list[quoteIndex]) {   // 诗句库变了也要能重新取
      quoteIndex = DM.logic.randomQuoteIndex(readLastQuote());
      saveLastQuote(quoteIndex);
    }
    return list[quoteIndex] || null;
  }

  function nextQuote() {
    var list = (DM.quotes && DM.quotes.list) || [];
    if (list.length < 2) return;
    quoteIndex = DM.logic.randomQuoteIndex(quoteIndex);
    saveLastQuote(quoteIndex);
  }

  function tplQuote() {
    var q = currentQuote();
    if (!q) return '';
    // 译文行没有内容也渲染出来，块高才不会因为中文/外文切换而变
    return '<div class="quote" data-act="next-quote" role="button" tabindex="0" title="点一下换一句">' +
      '<span class="quote__text">「' + U.esc(q.t) + '」</span>' +
      '<span class="quote__tr">' + (q.tr ? U.esc(q.tr) : '') + '</span>' +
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
        '<div class="card__foot"><button type="button" class="card__more" data-act="open-exams">去加一场 →</button></div>' +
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
      '<div class="card__foot"><button type="button" class="card__more" data-act="open-exams">全部 →</button></div>' +
      '</section>';
  }

  /* ---------------- 拾念快速记录 ---------------- */

  function tplIdeas() {
    var all = DM.store.get('ideas');
    var doneN = all.filter(function (x) { return x.done; }).length;
    return '<section class="card">' +
      '<div class="card__head">' +
      '<button type="button" class="card__title" data-go="ideas">拾念</button>' +
      '<span class="card__meta">' + all.length + ' 条' +
      (doneN ? ' · ' + doneN + ' 已实现' : '') + '</span>' +
      '</div>' +
      '<div class="card__body">' +
      '<form id="quick-idea" class="quick quick--fill">' +
      '<textarea class="quick__area" id="quick-input" maxlength="500" ' +
      'title="Ctrl+Enter 也能存下" placeholder="随手记一个念头"></textarea>' +
      '<button class="quick__send" type="submit" title="Ctrl+Enter 也能存">存下</button>' +
      '</form>' +
      '</div>' +
      '</section>';
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (!host) return;
    host.innerHTML =
      '<div class="home-top">' + tplDateBlock() + tplBrandSlot() + tplQuote() + '</div>' +
      tplDaySummary() +
      tplPriceBar() +
      '<div class="home-grid">' +
      tplPlanCard() + tplCourseCard() + tplExamCard() + tplFitnessCard() +
      '</div>' +
      '<div class="home-bottom">' + tplWeightCard() + tplIdeas() + '</div>';
  }

  /* ---------------- 交互 ---------------- */

  function togglePlan(id) {
    var list = plans();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id) continue;
      var p = list[i];

      var wasDone = DM.logic.planDone(p);

      if (p.target && p.target.total > 0) {
        var full = DM.logic.planBump(p);
        p.done = full;
        p.doneAt = full ? U.nowIso() : null;
      } else {
        p.done = !p.done;
        p.doneAt = p.done ? U.nowIso() : null;
      }

      DM.store.save('plans');

      var nowDone = DM.logic.planDone(p);

      // 刚好完成：先在原地划掉，再重绘
      if (!wasDone && nowDone && host) {
        var row = host.querySelector('.hrow[data-id="' + id + '"]');
        if (row) {
          row.classList.add('is-completing');
          setTimeout(render, 460);
          setTimeout(checkAllDone, 520);
          return;
        }
      }

      render();
      return;
    }
  }

  /** 今天的事全做完了 → 撒一下 */
  function checkAllDone() {
    var list = todayAll();
    if (!list.length) return;
    for (var i = 0; i < list.length; i++) {
      if (!DM.logic.planDone(list[i])) return;
    }
    DM.ui.celebrate();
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
    startPriceTick();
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
        if (goEl.dataset.plan && DM.page.fitness && DM.page.fitness._openPlan) {
          DM.page.fitness._openPlan();
        }
        return;
      }

      // 计划行：点一下就完成 / 进度 +1
      var planRow = e.target.closest('.hrow');
      if (planRow) { togglePlan(planRow.dataset.id); return; }

      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;

      if (actEl.dataset.act === 'next-quote') {
        nextQuote();
        render();
        var qEl = host.querySelector('.quote');
        if (qEl) qEl.classList.add('is-swap');
        return;
      }
      if (actEl.dataset.act === 'open-exams') {
        DM.go('courses');
        // 等路由渲染完再开抽屉，否则会被页面切换覆盖掉
        setTimeout(function () { if (DM.exams) DM.exams.open(); }, 80);
        return;
      }
      if (actEl.dataset.act === 'toggle') {
        var row = e.target.closest('.hrow');
        if (row) togglePlan(row.dataset.id);
        return;
      }
      if (actEl.dataset.act === 'add-body') { quickBody(); return; }
      if (actEl.dataset.act === 'price-tip') {
        var pd = DM.price.describe(new Date());
        DM.ui.openModal({
          title: 'DeepSeek 谷峰期',
          body: '<p class="modal__text">工作日 <b>09:00–12:00</b>、<b>14:00–18:00</b> 是高峰（全价）；' +
            '其余时间，以及周六、周日全天，是低谷（半价）。</p>' +
            '<p class="modal__text dim" style="margin-top:8px">时间按北京时间算。现在：' +
            U.esc(pd.text) + (pd.note ? '，' + U.esc(pd.note) : '') + '。</p>',
          footer: '<button class="btn btn--primary" type="button" data-act="close">知道了</button>'
        });
        return;
      }
    });

    el.addEventListener('keydown', function (e) {
      if (!e.target.closest || !e.target.closest('#quick-input')) return;
      if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
      e.preventDefault();
      saveQuickIdea();
    });

    // 手机上没键盘，靠这个按钮存（电脑端藏起来）
    el.addEventListener('submit', function (e) {
      if (!e.target.closest || !e.target.closest('#quick-idea')) return;
      e.preventDefault();
      saveQuickIdea();
    });
  }

  function saveQuickIdea() {
    var inp = host && host.querySelector('#quick-input');
    if (!inp) return false;
    if (!DM.ideasAdd || !DM.ideasAdd(inp.value)) return false;
    render();
    var next = host.querySelector('#quick-input');
    if (next) next.focus();
    return true;
  }

  DM.page.home = {
    mount: mount,
    render: render,
    unmount: function () { host = null; stopPriceTick(); },
    _summary: summary
  };
})(window);
