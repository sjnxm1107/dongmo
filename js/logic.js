/* 冬墨 · 业务逻辑（纯函数，不碰 DOM，Node 可测）
 * 课程周次过滤、时间冲突、今日课程、课程状态。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};
  var U = DM.util;

  /** 这门课在第 w 周上不上 */
  function inWeek(c, w) {
    if (!c || !c.weeks || !c.weeks.length) return true;
    return c.weeks.indexOf(w) >= 0;
  }

  function coursesOfWeek(courses, w) {
    return (courses || []).filter(function (c) { return inWeek(c, w); });
  }

  /** 同一天且节次区间相交 */
  function slotOverlap(a, b) {
    return a.day === b.day && a.startSlot <= b.endSlot && b.startSlot <= a.endSlot;
  }

  /** 周次有交集（任一方为「每周」即视为有交集） */
  function weekOverlap(a, b) {
    var A = a.weeks && a.weeks.length ? a.weeks : null;
    var B = b.weeks && b.weeks.length ? b.weeks : null;
    if (!A || !B) return true;
    for (var i = 0; i < A.length; i++) if (B.indexOf(A[i]) >= 0) return true;
    return false;
  }

  function overlaps(a, b) { return slotOverlap(a, b) && weekOverlap(a, b); }

  function findOverlap(courses, data, exceptId) {
    var list = courses || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (exceptId && c.id === exceptId) continue;
      if (overlaps(c, data)) return c;
    }
    return null;
  }

  /** 周一到周日的数字：周一=1 … 周日=7 */
  function dayIndex(d) {
    var w = d.getDay();
    return w === 0 ? 7 : w;
  }

  /** 某天的课（按起始节升序） */
  function coursesOn(courses, settings, date) {
    if (!courses || !settings) return [];
    var w = U.weekOf(date, settings.termStart);
    var day = dayIndex(date);
    return coursesOfWeek(courses, w)
      .filter(function (c) { return c.day === day; })
      .sort(function (a, b) { return a.startSlot - b.startSlot; });
  }

  /** 课程时间区间（分钟）：{ start, end } —— 按节次表算，不含特殊情况 */
  function courseMinutes(c, settings) {
    var st = (settings && settings.slotTimes) || [];
    var s = U.hhmmToMin(st[c.startSlot - 1] || '00:00');
    var e = U.hhmmToMin(st[c.endSlot - 1] || '00:00') + 45;
    return { start: s, end: e };
  }

  /* ---------- 特殊时间规则 ---------- */
  /* 现实里有些课不按节次表走，比如汇文楼的 3-4 节课实际是 10:20-11:55。
   * 规则只影响「显示位置」和「算不算在上课」，课程数据里的节次保持原样。 */

  var TIME_RULES = [
    { building: '汇文楼', slotFrom: 3, slotTo: 4, start: '10:20', end: '11:55' }
  ];

  /** 这门课命中哪条特殊规则；没命中返回 null */
  function timeRule(course) {
    var loc = String((course && course.location) || '');
    for (var i = 0; i < TIME_RULES.length; i++) {
      var r = TIME_RULES[i];
      if (loc.indexOf(r.building) >= 0 && course.startSlot === r.slotFrom && course.endSlot === r.slotTo) {
        return r;
      }
    }
    return null;
  }

  /** 显示用的时间区间：命中规则就用规则时间 */
  function courseSpan(c, settings) {
    var r = timeRule(c);
    if (r) return { start: U.hhmmToMin(r.start), end: U.hhmmToMin(r.end), custom: true };
    var m = courseMinutes(c, settings);
    return { start: m.start, end: m.end, custom: false };
  }

  /** 'now' 进行中 / 'next' 还没上 / 'done' 已结束 */
  function courseStatus(c, settings, now) {
    var m = courseSpan(c, settings);
    var cur = now.getHours() * 60 + now.getMinutes();
    if (cur >= m.start && cur < m.end) return 'now';
    if (cur < m.start) return 'next';
    return 'done';
  }

  /** 距离某节课开始还有多少分钟（负数表示已开始） */
  function minutesUntil(c, settings, now) {
    var m = courseSpan(c, settings);
    var cur = now.getHours() * 60 + now.getMinutes();
    return m.start - cur;
  }

  /** 课程表单校验：返回 null 表示通过，否则返回中文原因 */
  function validateCourse(d) {
    if (!d) return '课程数据为空';
    if (!d.name || !String(d.name).trim()) return '课名不能为空';
    var day = +d.day, s = +d.startSlot, e = +d.endSlot;
    if (!(day >= 1 && day <= 7)) return '星期要选周一到周日';
    if (!(s >= 1 && s <= 12)) return '起始节次要在 1–12 之间';
    if (!(e >= 1 && e <= 12)) return '结束节次要在 1–12 之间';
    if (e < s) return '结束节次不能小于起始节次';
    return null;
  }

  /* ---------- 今日计划 ---------- */
  /** 某天的计划，按「未完成在前 → 重要在前 → 添加时间升序」排 */
  function plansOn(plans, day) {
    return (plans || []).filter(function (p) { return p.date === day; }).sort(U.comparePlan);
  }

  /** 长期计划：没有日期，不跨天结转 */
  function longPlans(plans) {
    return (plans || []).filter(function (p) { return p.date === null; }).sort(U.comparePlan);
  }

  /** 未来的计划：日期在今天之后 */
  function futurePlans(plans, today) {
    return (plans || []).filter(function (p) {
      return p.date && p.date > today;
    }).sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date)) || U.comparePlan(a, b);
    });
  }

  /** 计划是否已经做完（有进度的按进度算） */
  function planDone(p) {
    if (!p) return false;
    if (p.target && p.target.total > 0) return p.target.cur >= p.target.total;
    return !!p.done;
  }

  /** 进度加一，返回是否已经到顶 */
  function planBump(p) {
    if (!p || !p.target || p.target.total <= 0) return false;
    p.target.cur = Math.min(p.target.total, p.target.cur + 1);
    return p.target.cur >= p.target.total;
  }

  /** 进度减一（误加回滚），减到 0 返回 true */
  function planUnbump(p) {
    if (!p || !p.target || p.target.total <= 0) return false;
    p.target.cur = Math.max(0, p.target.cur - 1);
    return p.target.cur === 0;
  }

  function planProgress(list) {
    var total = (list || []).length;
    var done = 0;
    for (var i = 0; i < total; i++) if (planDone(list[i])) done++;
    return { total: total, done: done, percent: total ? Math.round(done / total * 100) : 0 };
  }

  /** 完成的先后：doneAt 新的在前；没记时间的排最后，同组按创建时间倒序 */
  function compareDoneAt(a, b) {
    var x = a.doneAt ? String(a.doneAt) : '';
    var y = b.doneAt ? String(b.doneAt) : '';
    if (x !== y) {
      if (!x) return 1;
      if (!y) return -1;
      return y.localeCompare(x);
    }
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  }

  /**
   * 已完成的分成「最近显示的」和「收进已完成里的」。
   * 页面上只留最近 limit 条（不看是哪天完成的），其余靠「已完成 N 条」入口看。
   */
  function recentDone(list, limit) {
    var n = limit == null ? 5 : Math.max(0, limit | 0);
    var all = (list || []).filter(planDone).sort(compareDoneAt);
    return {
      all: all,
      shown: all.slice(0, n),
      hidden: all.slice(n),
      total: all.length
    };
  }

  /** 把昨天未完成的带到今天，幂等。返回新增条数 */
  function rollover(plans, today, yesterday) {
    var list = plans || [];
    var pending = list.filter(function (p) {
      return p.date === yesterday && !p.done && !p.rolled;
    });
    var added = 0;
    pending.forEach(function (p) {
      var dup = false;
      for (var i = 0; i < list.length; i++) {
        var q = list[i];
        if (q.date === today && q.carriedFrom === yesterday && q.text === p.text) { dup = true; break; }
      }
      if (!dup) {
        list.push({
          id: U.uid('p'),
          date: today,
          text: p.text,
          target: p.target ? { cur: p.target.cur, total: p.target.total } : null,
          dueNote: p.dueNote || '',
          important: !!p.important,
          done: false,
          doneAt: null,
          createdAt: U.nowIso(),
          rolled: false,
          carriedFrom: yesterday
        });
        added++;
      }
      p.rolled = true;
    });
    return added;
  }

  /* ---------- 健身 ---------- */

  function dayPlan(fitness, dayIdx) {
    var wp = (fitness && fitness.weekPlan) || {};
    var d = wp[dayIdx] || wp[String(dayIdx)];
    if (!d) return { label: '', rest: true, exercises: [] };
    return {
      label: d.label || '',
      rest: d.rest !== false || !(d.exercises && d.exercises.length),
      exercises: d.exercises || []
    };
  }

  /** 今天该练什么 */
  function todayWorkout(fitness, date) {
    var idx = dayIndex(date);
    var d = dayPlan(fitness, idx);
    return { dayIdx: idx, label: d.label, rest: d.rest, exercises: d.exercises };
  }

  function logsOn(logs, date) {
    return (logs || []).filter(function (l) { return l.date === date; });
  }

  function checkedIn(logs, date) {
    return logsOn(logs, date).length > 0;
  }

  function weekRange(date) {
    var mon = U.mondayOf(date);
    return { from: U.dateStr(mon), to: U.dateStr(U.addDays(mon, 6)) };
  }

  /** 本周练了几次（周一起算） */
  function countInWeek(logs, date) {
    var r = weekRange(date);
    return (logs || []).filter(function (l) { return l.date >= r.from && l.date <= r.to; }).length;
  }

  /** 距上次训练几天（没有记录返回 null，今天练过返回 0） */
  function daysSinceLast(logs, date) {
    var list = (logs || []).slice().sort(U.compareByDate);
    var today = U.dateStr(date);
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].date <= today) {
        return U.daysBetween(U.parseDate(list[i].date), date);
      }
    }
    return null;
  }

  function bodySorted(body) {
    return (body || []).slice().sort(U.compareByDate);
  }

  function bodyLast(body) {
    var s = bodySorted(body);
    return s.length ? s[s.length - 1] : null;
  }

  /** 最新一次与上一次的体重差（kg，一位小数）；不足两条返回 null */
  function bodyDelta(body) {
    var s = bodySorted(body);
    if (s.length < 2) return null;
    var a = s[s.length - 2], b = s[s.length - 1];
    return Math.round((b.weight - a.weight) * 10) / 10;
  }

  /** 取最近 days 天的体重点（days 为空/0 表示全部） */
  function bodySeries(body, days, today) {
    var s = bodySorted(body);
    if (!days) return s;
    var from = U.dateStr(U.addDays(today, -(days - 1)));
    return s.filter(function (p) { return p.date >= from; });
  }

  /** 用 BMI 估体脂率：男 1.2×BMI + 0.23×年龄 - 16.2；女 1.2×BMI + 0.23×年龄 - 5.4 */
  function bodyFatOf(weight, height, age, sex) {
    if (!weight || !height) return null;
    var bmi = Number(weight) / Math.pow(Number(height) / 100, 2);
    var base = 1.2 * bmi + 0.23 * Number(age || 20);
    var fat = sex === 0 ? base - 5.4 : base - 16.2;
    return Math.round(Math.max(0, Math.min(60, fat)) * 10) / 10;
  }

  /** 取某个身体指标的时间序列：[{date, value}]，跳过没填这个指标的记录 */  function bodyMetric(body, key) {
    return bodySorted(body)
      .filter(function (p) { return p[key] != null; })
      .map(function (p) { return { date: p.date, value: p[key] }; });
  }

  /** 把体重点换算成 svg 坐标 */
  function chartPath(series, w, h, pad) {
    var pts = series || [];
    if (!pts.length) return { line: '', dots: [], min: 0, max: 0 };
    var vals = pts.map(function (p) { return p.weight != null ? p.weight : p.value; });
    var min = Math.min.apply(null, vals) - 1;
    var max = Math.max.apply(null, vals) + 1;
    var span = max - min || 1;
    var innerW = w - pad * 2;
    var innerH = h - pad * 2;
    var dots = pts.map(function (p, i) {
      var x = pts.length === 1 ? pad + innerW / 2 : pad + (i / (pts.length - 1)) * innerW;
      var y = h - pad - (((p.weight != null ? p.weight : p.value) - min) / span) * innerH;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, date: p.date, weight: p.weight };
    });
    var line = dots.map(function (d, i) {
      return (i === 0 ? 'M' : 'L') + d.x + ' ' + d.y;
    }).join(' ');
    return { line: line, dots: dots, min: min, max: max };
  }

  /* ---------- 每日诗句 ---------- */

  /** 按日期取句；offset 用于「换一句」。用绝对天数，跨年也连续 */
  function quoteOfDay(date, offset) {
    var list = (DM.quotes && DM.quotes.list) || [];
    if (!list.length) return null;

    var d = date || new Date();
    var dayIdx = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / U.DAY_MS) + (offset || 0);

    // 中文和外文分开，按「每 3 天一条外文」轮，避免连着好几天都是中文
    var cn = [], fr = [];
    for (var i = 0; i < list.length; i++) {
      (list[i].tr ? fr : cn).push(list[i]);
    }

    var turn = ((dayIdx % 3) + 3) % 3;
    var group = Math.floor(dayIdx / 3);

    if (turn === 0 && fr.length) {
      var fi = ((group % fr.length) + fr.length) % fr.length;
      return fr[fi];
    }
    if (!cn.length) return list[((dayIdx % list.length) + list.length) % list.length];

    var ci = (group * 2 + (turn === 1 ? 0 : 1)) % cn.length;
    if (ci < 0) ci += cn.length;
    return cn[ci];
  }

  /* ---------- 随机诗句（首页每次打开换一句） ---------- */

  /** 随机一个序号；给了 exclude 就在剩下的里挑，保证不和上一次重复 */
  function randomQuoteIndex(exclude, rnd) {
    var list = (DM.quotes && DM.quotes.list) || [];
    var n = list.length;
    if (!n) return -1;

    var r = typeof rnd === 'function' ? Number(rnd()) : Math.random();
    if (!isFinite(r) || r < 0) r = 0;
    r = r - Math.floor(r);   // 只取小数部分，rnd 传 1 也不会越界

    var skip = (typeof exclude === 'number' && exclude >= 0 && exclude < n) ? exclude : -1;
    if (skip < 0 || n === 1) return Math.floor(r * n) % n;

    var j = Math.floor(r * (n - 1)) % (n - 1);
    return j >= skip ? j + 1 : j;
  }

  function randomQuote(exclude, rnd) {
    var list = (DM.quotes && DM.quotes.list) || [];
    var i = randomQuoteIndex(exclude, rnd);
    return i < 0 ? null : list[i];
  }

  /* ---------- 当前课程 ---------- */
  /** 把分钟数说成「25 分钟」「1 小时 20 分钟」 */
  function fmtLeft(mins) {
    mins = Math.max(0, Math.round(mins || 0));
    if (mins < 60) return mins + ' 分钟';
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return m ? h + ' 小时 ' + m + ' 分钟' : h + ' 小时';
  }

  /** 此刻正在上的课（可能不止一门） */
  function coursesAt(courses, settings, now) {
    var list = coursesOn(courses, settings, now);
    var cur = now.getHours() * 60 + now.getMinutes();
    return list.filter(function (c) {
      var m = courseSpan(c, settings);
      return cur >= m.start && cur < m.end;
    });
  }

  /** 课程表顶部横幅与首页课程卡共用这一份文案 */
  function courseBanner(courses, settings, now) {
    if (!courses || !settings) return { state: 'none', text: '今天没课', course: null };
    var list = coursesOn(courses, settings, now);
    var cur = now.getHours() * 60 + now.getMinutes();
    var i, m;

    for (i = 0; i < list.length; i++) {
      m = courseSpan(list[i], settings);
      if (cur >= m.start && cur < m.end) {
        return {
          state: 'now',
          course: list[i],
          text: '正在上 · ' + list[i].name + ' · ' + (list[i].location || '教室未填') +
            ' · 还剩 ' + fmtLeft(m.end - cur)
        };
      }
    }

    if (!list.length) return { state: 'none', text: '今天没课', course: null };

    for (i = 0; i < list.length; i++) {
      m = courseSpan(list[i], settings);
      if (cur < m.start) {
        return {
          state: 'next',
          course: list[i],
          text: '下一节 ' + U.minToHHMM(m.start) + ' · ' + list[i].name + ' · ' + (list[i].location || '教室未填') +
            ' · ' + fmtLeft(m.start - cur) + '后'
        };
      }
    }

    return { state: 'done', course: null, text: '今天的课上完了' };
  }

  /** 训练时长序列：[{date, minutes}]，只含有记录的 */
  function durationSeries(logs) {
    return (logs || [])
      .filter(function (l) { return l.minutes != null && l.minutes > 0; })
      .slice()
      .sort(U.compareByDate)
      .map(function (l) { return { date: l.date, minutes: l.minutes }; });
  }

  /* ---------- 考试 ---------- */

  /** 还没考完的考试，按时间升序 */
  function examsUpcoming(exams, now) {
    var cur = now || new Date();
    return (exams || []).filter(function (e) {
      var d = U.parseDate(e.date);
      if (!d) return false;
      var end = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      end.setMinutes(U.hhmmToMin(e.end || '23:59'));
      return end.getTime() > cur.getTime();
    }).slice().sort(function (a, b) {
      return (a.date + ' ' + a.start).localeCompare(b.date + ' ' + b.start);
    });
  }

  /**
   * 倒计时：{ days, state: 'past'|'today'|'soon'|'far', text }
   * past 已结束 / today 今天（可能还没开始或正在考）/ soon 明天 / far 还有 N 天
   */
  function examCountdown(exam, now) {
    var cur = now || new Date();
    var d = U.parseDate(exam.date);
    if (!d) return null;

    var startAt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    startAt.setMinutes(U.hhmmToMin(exam.start || '08:00'));

    var endAt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    endAt.setMinutes(U.hhmmToMin(exam.end || '10:00'));

    var today = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate());
    var dayOfExam = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var days = Math.round((dayOfExam.getTime() - today.getTime()) / U.DAY_MS);

    if (cur.getTime() > endAt.getTime()) return { days: days, state: 'past', text: '已结束' };
    if (cur.getTime() >= startAt.getTime()) return { days: 0, state: 'today', text: '今天 · 正在考' };
    if (days === 0) {
      var mins = Math.round((startAt.getTime() - cur.getTime()) / 60000);
      return { days: 0, state: 'today', text: '今天 · ' + fmtLeft(mins) + '后' };
    }
    if (days === 1) return { days: 1, state: 'soon', text: '明天' };
    return { days: days, state: 'far', text: '还有 ' + days + ' 天' };
  }

  /** 某一天的考试 */
  function examsOn(exams, dateStr) {
    return (exams || []).filter(function (e) { return e.date === dateStr; });
  }

  DM.logic = {
    inWeek: inWeek,
    coursesOfWeek: coursesOfWeek,
    slotOverlap: slotOverlap,
    weekOverlap: weekOverlap,
    overlaps: overlaps,
    findOverlap: findOverlap,
    dayIndex: dayIndex,
    coursesOn: coursesOn,
    courseMinutes: courseMinutes,
    timeRule: timeRule,
    courseSpan: courseSpan,
    TIME_RULES: TIME_RULES,
    courseStatus: courseStatus,
    minutesUntil: minutesUntil,
    validateCourse: validateCourse,
    plansOn: plansOn,
    longPlans: longPlans,
    futurePlans: futurePlans,
    planDone: planDone,
    planBump: planBump,
    planUnbump: planUnbump,
    planProgress: planProgress,
    recentDone: recentDone,
    rollover: rollover,
    dayPlan: dayPlan,
    todayWorkout: todayWorkout,
    logsOn: logsOn,
    checkedIn: checkedIn,
    weekRange: weekRange,
    countInWeek: countInWeek,
    daysSinceLast: daysSinceLast,
    bodySorted: bodySorted,
    bodyLast: bodyLast,
    bodyDelta: bodyDelta,
    bodySeries: bodySeries,
    bodyMetric: bodyMetric,
    bodyFatOf: bodyFatOf,
    chartPath: chartPath,
    quoteOfDay: quoteOfDay,
    randomQuoteIndex: randomQuoteIndex,
    randomQuote: randomQuote,
    fmtLeft: fmtLeft,
    coursesAt: coursesAt,
    courseBanner: courseBanner,
    durationSeries: durationSeries,
    examsUpcoming: examsUpcoming,
    examCountdown: examCountdown,
    examsOn: examsOn
  };
})(typeof window !== 'undefined' ? window : globalThis);
