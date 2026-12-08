/* 冬墨 · 数据层
 * 只负责：读 / 写 / 规范化 / 快照 / 导入校验。不碰 DOM。
 * 在 Node 里跑测试时，root.localStorage 由测试注入。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var PREFIX = 'dongmo:';
  var VERSION = 1;
  var SECTIONS = ['settings', 'courses', 'plans', 'fitness', 'body', 'ideas', 'exams', 'deleted'];
  var SNAP_KEEP = 7;
  var TOMB_DAYS = 120;   // 删除记录保留天数：够两台设备都同步到就行

  var DEFAULT_SLOT_TIMES = [
    '08:00', '08:55', '10:00', '10:55', '14:00', '14:55',
    '16:00', '16:55', '19:00', '19:55', '20:50', '21:45'
  ];

  var state = {
    settings: null, courses: [], plans: [], fitness: null,
    body: [], ideas: [], exams: [],
    deleted: {}     // 删除记录（墓碑）：{ courses: { id: 删除时间 }, plans: {...}, ... }
  };
  var meta = null;
  var listeners = [];
  var initialized = false;

  /* ---------------- 存储原语 ---------------- */

  function k(name) { return PREFIX + name; }

  function ls() { return root.localStorage; }

  function readRaw(name, fallback) {
    var s;
    try { s = ls().getItem(k(name)); } catch (e) { return fallback; }
    if (s == null) return fallback;
    try { return JSON.parse(s); } catch (e) { return fallback; }
  }

  function writeRaw(name, val) {
    var err = new Error('STORAGE_WRITE_FAILED');
    err.dongmo = true;
    try {
      ls().setItem(k(name), JSON.stringify(val));
    } catch (e) {
      err.cause = e;
      err.name = e && e.name ? e.name : 'StorageError';
      throw err;
    }
  }

  /* ---------------- 默认值 ---------------- */

  function defaultSettings() {
    return {
      termName: '2026-2027-1',
      termStart: '2026-08-24',
      slotTimes: DEFAULT_SLOT_TIMES.slice(),
      height: 173,     // cm，算体脂用
      age: 20,         // 岁
      sex: 1,          // 1 = 男，0 = 女
      speakGap: 3      // 播报时数数的间隔（秒）
    };
  }

  function emptyDay() { return { label: '', rest: true, exercises: [] }; }

  function defaultFitness() {
    var w = {};
    for (var i = 1; i <= 7; i++) w[i] = emptyDay();
    return { weekPlan: w, logs: [] };
  }

  function defaultMeta() {
    return {
      version: VERSION,
      lastWriteAt: null,
      lastSnapshot: null,
      lastExportAt: null,
      seeded: false
    };
  }

  /* ---------------- 规范化 ---------------- */

  function s(v, max) {
    var t = v == null ? '' : String(v);
    return max && t.length > max ? t.slice(0, max) : t;
  }

  function intIn(v, lo, hi, dflt) {
    var n = parseInt(v, 10);
    if (isNaN(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  }

  function normalizeSettings(raw) {
    var out = defaultSettings();
    if (!U.isObj(raw)) return out;
    if (raw.termName) out.termName = s(raw.termName, 30);
    if (raw.termStart && /^\d{4}-\d{2}-\d{2}$/.test(raw.termStart)) out.termStart = raw.termStart;
    if (U.isArr(raw.slotTimes) && raw.slotTimes.length) {
      out.slotTimes = raw.slotTimes
        .filter(function (t) { return /^\d{1,2}:\d{2}$/.test(String(t)); })
        .slice(0, 16);
      if (!out.slotTimes.length) out.slotTimes = DEFAULT_SLOT_TIMES.slice();
    }
    if (raw.height != null && isFinite(Number(raw.height)) && Number(raw.height) >= 100 && Number(raw.height) <= 250) {
      out.height = Math.round(Number(raw.height));
    }
    if (raw.age != null && isFinite(Number(raw.age)) && Number(raw.age) >= 5 && Number(raw.age) <= 100) {
      out.age = Math.round(Number(raw.age));
    }
    if (raw.sex === 0 || raw.sex === 1) out.sex = raw.sex;
    if (raw.speakGap != null && isFinite(Number(raw.speakGap))) {
      var gap = Math.round(Number(raw.speakGap));
      if (gap >= 1 && gap <= 20) out.speakGap = gap;
    }
    return out;
  }

  function normalizeWeeks(raw) {
    if (!U.isArr(raw)) return [];
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var n = parseInt(raw[i], 10);
      if (!isNaN(n) && n >= 1 && n <= 40 && !seen[n]) { seen[n] = 1; out.push(n); }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function normalizeCourse(raw) {
    if (!U.isObj(raw)) return null;
    var name = s(raw.name, 40).trim();
    if (!name) return null;
    var start = intIn(raw.startSlot, 1, 12, 1);
    var end = intIn(raw.endSlot, 1, 12, start);
    if (end < start) end = start;
    return {
      id: s(raw.id) || U.uid('c'),
      name: name,
      teacher: s(raw.teacher, 20),
      location: s(raw.location, 30),
      day: intIn(raw.day, 1, 7, 1),
      startSlot: start,
      endSlot: end,
      weeks: normalizeWeeks(raw.weeks),
      note: s(raw.note, 50)
    };
  }

  function normalizePlan(raw) {
    if (!U.isObj(raw)) return null;
    var text = s(raw.text, 100).trim();
    if (!text) return null;

    // date：'YYYY-MM-DD' 有日期；null 表示长期计划（不跨天结转）
    var date;
    if (raw.date === null || raw.date === '') date = null;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) date = raw.date;
    else date = U.todayStr();   // 老数据没写日期时兜底成今天

    // target：{ cur, total } 进度目标，可为 null
    var target = null;
    if (U.isObj(raw.target)) {
      var total = Math.round(Number(raw.target.total));
      var cur = Math.round(Number(raw.target.cur));
      if (isFinite(total) && total > 0) {
        total = Math.min(999, total);
        cur = Math.max(0, Math.min(total, isFinite(cur) ? cur : 0));
        target = { cur: cur, total: total };
      }
    }

    return {
      id: s(raw.id) || U.uid('p'),
      date: date,
      text: text,
      time: /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : null,
      target: target,
      dueNote: s(raw.dueNote, 20),
      important: !!raw.important,
      done: !!raw.done,
      doneAt: raw.doneAt || null,
      createdAt: s(raw.createdAt) || U.nowIso(),
      rolled: !!raw.rolled,
      carriedFrom: raw.carriedFrom || null
    };
  }

  function normalizeExercise(raw) {
    if (!U.isObj(raw)) return null;
    var name = s(raw.name, 20).trim();
    if (!name) return null;
    return {
      name: name,
      sets: intIn(raw.sets, 1, 20, 3),
      reps: s(raw.reps, 12) || '10',
      per: intIn(raw.per, 1, 30, 3),        // 做一次大概几秒，播报用
      note: s(raw.note, 30),
      done: !!raw.done,
      weight: raw.weight == null || raw.weight === '' ? null : (Number(raw.weight) || 0)
    };
  }

  function normalizeDay(raw) {
    var d = emptyDay();
    if (!U.isObj(raw)) return d;
    d.label = s(raw.label, 10);
    d.rest = raw.rest !== false;
    if (U.isArr(raw.exercises)) {
      d.exercises = raw.exercises.map(normalizeExercise).filter(Boolean);
    }
    if (!d.exercises.length) d.rest = true;
    return d;
  }

  function normalizeFitness(raw) {
    var out = defaultFitness();
    if (!U.isObj(raw)) return out;
    if (U.isObj(raw.weekPlan)) {
      for (var d = 1; d <= 7; d++) {
        out.weekPlan[d] = normalizeDay(raw.weekPlan[d] || raw.weekPlan[String(d)]);
      }
    }
    if (U.isArr(raw.logs)) {
      out.logs = raw.logs.map(normalizeLog).filter(Boolean);
    }
    return out;
  }

  function normalizeLog(raw) {
    if (!U.isObj(raw)) return null;
    var date = /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
    if (!date) return null;
    return {
      id: s(raw.id) || U.uid('l'),
      date: date,
      weekday: intIn(raw.weekday, 1, 7, 1),
      label: s(raw.label, 10),
      exercises: U.isArr(raw.exercises) ? raw.exercises.map(normalizeExercise).filter(Boolean) : [],
      minutes: raw.minutes == null || raw.minutes === '' ? null : intIn(raw.minutes, 1, 600, 0),
      note: s(raw.note, 100),
      completedAt: s(raw.completedAt) || U.nowIso()
    };
  }

  function normalizeBody(raw) {
    if (!U.isObj(raw)) return null;
    var date = /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
    var w = Number(raw.weight);
    if (!date || !isFinite(w) || w < 20 || w > 300) return null;
    function num(v) {
      if (v == null || v === '') return null;
      var n = Number(v);
      return isFinite(n) ? Math.round(n * 10) / 10 : null;
    }
    return {
      id: s(raw.id) || U.uid('b'),
      date: date,
      weight: Math.round(w * 10) / 10,
      bodyFat: num(raw.bodyFat),
      chest: num(raw.chest),
      waist: num(raw.waist),
      hip: num(raw.hip),
      arm: num(raw.arm),
      note: s(raw.note, 50)
    };
  }

  function normalizeCourses(list) {
    if (!U.isArr(list)) return [];
    return list.map(normalizeCourse).filter(Boolean);
  }

  function normalizePlans(list) {
    if (!U.isArr(list)) return [];
    return list.map(normalizePlan).filter(Boolean);
  }

  function normalizeBodyList(list) {
    if (!U.isArr(list)) return [];
    var out = list.map(normalizeBody).filter(Boolean);
    out.sort(U.compareByDate);
    return out;
  }

  function normalizeIdea(raw) {
    if (!U.isObj(raw)) return null;
    var text = s(raw.text, 500).trim();
    if (!text) return null;
    return {
      id: s(raw.id) || U.uid('i'),
      text: text,
      done: !!raw.done,
      createdAt: s(raw.createdAt) || U.nowIso()
    };
  }

  /** 拾念按时间倒序存，最新的在最前 */
  function normalizeIdeas(list) {
    if (!U.isArr(list)) return [];
    return list.map(normalizeIdea).filter(Boolean).sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
  }

  function normalizeExam(raw) {
    if (!U.isObj(raw)) return null;
    var course = s(raw.course, 60).trim();
    var date = s(raw.date, 10);
    if (!course || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return {
      id: s(raw.id) || U.uid('e'),
      course: course,
      date: date,
      start: /^\d{2}:\d{2}$/.test(s(raw.start)) ? s(raw.start) : '08:00',
      end: /^\d{2}:\d{2}$/.test(s(raw.end)) ? s(raw.end) : '10:00',
      location: s(raw.location, 60).trim(),
      note: s(raw.note, 100).trim()
    };
  }

  /** 考试按日期 + 开始时间升序，最早的在最前 */
  function normalizeExams(list) {
    if (!U.isArr(list)) return [];
    return list.map(normalizeExam).filter(Boolean).sort(function (a, b) {
      return (a.date + ' ' + a.start).localeCompare(b.date + ' ' + b.start);
    });
  }

  /** 删除记录：{ 板块: { id: '时间' } }，只认合法时间字符串 */
  function normalizeDeleted(raw) {
    var out = {};
    if (!U.isObj(raw)) return out;
    Object.keys(raw).forEach(function (sec) {
      if (!U.isObj(raw[sec])) return;
      var m = {};
      Object.keys(raw[sec]).forEach(function (id) {
        var ts = raw[sec][id];
        if (id && typeof ts === 'string' && ts) m[id] = ts;
      });
      if (Object.keys(m).length) out[sec] = m;
    });
    return out;
  }

  /**
   * 同一门课的"业务指纹"。
   * 同步合并时不能只认 id：两端各导入过一次课表，同一门课就是两条不同 id，
   * 光看 id 会越同步越多。这里只认「同一时间、同一地点、同一位老师」，
   * 周次和备注不参与——同一门课两次导入，周次经常写得不完全一样。
   * 是不是真重复还要再看周次有没有交集（见 weekTouch）。
   */
  function courseKey(c) {
    if (!c) return '';
    return [
      c.name || '', c.teacher || '', c.location || '',
      c.day == null ? '' : c.day,
      c.startSlot == null ? '' : c.startSlot,
      c.endSlot == null ? '' : c.endSlot
    ].join('|');
  }

  /** 两段周次有没有交集；任一方为空（每周）就算有 */
  function weekTouch(a, b) {
    var A = a && a.length ? a : null;
    var B = b && b.length ? b : null;
    if (!A || !B) return true;
    for (var i = 0; i < A.length; i++) if (B.indexOf(A[i]) >= 0) return true;
    return false;
  }

  /** 合并两段周次：有一边是「每周」，合起来还是「每周」 */
  function unionWeeks(a, b) {
    var A = a && a.length ? a : null;
    var B = b && b.length ? b : null;
    if (!A || !B) return [];
    var m = {};
    A.concat(B).forEach(function (w) { m[w] = 1; });
    return Object.keys(m).map(Number).sort(function (x, y) { return x - y; });
  }

  /* ---------------- 删除记录（墓碑） ---------------- */

  function tombstone(sec, id) {
    if (!sec || !id) return;
    if (!state.deleted[sec]) state.deleted[sec] = {};
    state.deleted[sec][id] = U.nowIso();
  }

  function untombstone(sec, id) {
    var m = state.deleted[sec];
    if (!m) return;
    delete m[id];
    if (!Object.keys(m).length) delete state.deleted[sec];
  }

  function isTombstoned(sec, id) {
    var m = state.deleted[sec];
    return !!(m && id && m[id]);
  }

  /** 清掉太久以前的删除记录，免得无限长大 */
  function pruneDeleted() {
    var cut = Date.now() - TOMB_DAYS * 86400000;
    var changed = false;
    Object.keys(state.deleted).forEach(function (sec) {
      var m = state.deleted[sec];
      Object.keys(m).forEach(function (id) {
        var t = Date.parse(m[id]);
        if (!isFinite(t) || t < cut) { delete m[id]; changed = true; }
      });
      if (!Object.keys(m).length) { delete state.deleted[sec]; changed = true; }
    });
    if (changed) {
      try { writeRaw('deleted', state.deleted); } catch (e) { /* 清不掉不影响用 */ }
    }
  }

  /** 某个板块的列表（打卡记录在 fitness.logs 里，单独取） */
  function listFor(sec) {
    if (sec === 'logs') return (state.fitness && state.fitness.logs) || null;
    return U.isArr(state[sec]) ? state[sec] : null;
  }

  /**
   * 按 id 删一条，并留下删除记录。
   * 返回被删的那条（撤销时原样塞回去），找不到返回 null。
   */
  function removeById(sec, id) {
    var list = listFor(sec);
    if (!list || !id) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) {
        var item = list.splice(i, 1)[0];
        tombstone(sec, id);
        save(sec === 'logs' ? 'fitness' : sec);
        save('deleted');
        return item;
      }
    }
    return null;
  }

  /** 撤销删除：清掉删除记录，按原位置放回去 */
  function restoreById(sec, item, index) {
    var list = listFor(sec);
    if (!list || !item) return false;
    untombstone(sec, item.id);
    var at = (index == null || index < 0 || index > list.length) ? list.length : index;
    list.splice(at, 0, item);
    save(sec === 'logs' ? 'fitness' : sec);
    save('deleted');
    return true;
  }

  /** 本地课程去重：同一门课（同时间同地点，周次有交集）只留一条，周次取并集。返回删掉几条 */
  function dedupeCourses() {
    var kept = [];
    var dropped = 0;
    (state.courses || []).forEach(function (c) {
      if (!c) return;
      var hit = -1;
      for (var i = 0; i < kept.length; i++) {
        if (courseKey(kept[i]) === courseKey(c) && weekTouch(kept[i].weeks, c.weeks)) {
          hit = i;
          break;
        }
      }
      if (hit < 0) { kept.push(c); return; }

      // 合并：周次取并集，备注留长的那条
      var first = kept[hit];
      first.weeks = unionWeeks(first.weeks, c.weeks);
      if (String(c.note || '').length > String(first.note || '').length) first.note = c.note;
      dropped++;
    });
    if (dropped) {
      state.courses = kept;
      writeRaw('courses', state.courses);
      meta.lastWriteAt = U.nowIso();
      try { writeRaw('meta', meta); } catch (e) { /* 同上 */ }
    }
    return dropped;
  }

  /* ---------------- 生命周期 ---------------- */

  function init() {
    meta = readRaw('meta', null);
    if (!U.isObj(meta)) meta = defaultMeta();
    if (!meta.version) meta.version = VERSION;

    state.settings = normalizeSettings(readRaw('settings', null));
    state.courses = normalizeCourses(readRaw('courses', []));
    state.plans = normalizePlans(readRaw('plans', []));
    state.fitness = normalizeFitness(readRaw('fitness', null));
    state.body = normalizeBodyList(readRaw('body', []));
    state.ideas = normalizeIdeas(readRaw('ideas', []));
    state.exams = normalizeExams(readRaw('exams', []));
    state.deleted = normalizeDeleted(readRaw('deleted', {}));
    pruneDeleted();

    // 首次运行：把 seed.js 里的课程灌进来（只灌一次）
    if (!state.courses.length && !meta.seeded && U.isObj(root.DM_SEED)) {
      var seed = root.DM_SEED;
      if (U.isObj(seed.term)) {
        if (seed.term.name) state.settings.termName = s(seed.term.name, 30);
        if (/^\d{4}-\d{2}-\d{2}$/.test(seed.term.startDate)) state.settings.termStart = seed.term.startDate;
      }
      var seeded = normalizeCourses(seed.courses);
      if (seeded.length) {
        state.courses = seeded;
        writeRaw('courses', state.courses);
        writeRaw('settings', state.settings);
      }
      meta.seeded = true;
      writeRaw('meta', meta);
    }

    // 老数据里可能同一条课存了两遍（两端各导入过一次课表）。开局理一遍，
    // 数量记在 meta 里，启动后提示一句，别让人以为课自己少了。
    try {
      var dup = dedupeCourses();
      if (dup) {
        meta.dedupeNotice = dup;
        writeRaw('meta', meta);
      }
    } catch (e) { /* 清理失败不能挡住启动 */ }

    initialized = true;
    return state;
  }

  /** 取走「清理了几条重复课程」的提示（取完清空） */
  function takeDedupeNotice() {
    if (!meta || !meta.dedupeNotice) return 0;
    var n = meta.dedupeNotice;
    meta.dedupeNotice = 0;
    try { writeRaw('meta', meta); } catch (e) { /* 无关紧要 */ }
    return n;
  }

  function get(name) { return state[name]; }

  function save(name) {
    if (SECTIONS.indexOf(name) < 0) throw new Error('UNKNOWN_SECTION:' + name);
    writeRaw(name, state[name]);
    meta.lastWriteAt = U.nowIso();
    try { writeRaw('meta', meta); } catch (e) { /* meta 写失败不掩盖主数据已写成功 */ }
    emit(name);
    return state[name];
  }

  /* ---------------- 事件 ---------------- */

  function on(fn) {
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  function emit(name) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](name, state); } catch (e) { /* 单个监听器出错不影响其他 */ }
    }
  }

  /* ---------------- 快照 ---------------- */

  function payload() {
    return {
      settings: U.clone(state.settings),
      courses: U.clone(state.courses),
      plans: U.clone(state.plans),
      fitness: U.clone(state.fitness),
      body: U.clone(state.body),
      ideas: U.clone(state.ideas),
      exams: U.clone(state.exams),
      deleted: U.clone(state.deleted)
    };
  }

  function snapshotList() {
    var all = readRaw('snapshots', {}) || {};
    return Object.keys(all).sort().map(function (d) {
      return { date: d, at: all[d].at, counts: countOf(all[d].data) };
    });
  }

  function takeSnapshotIfNeeded(day) {
    var today = day || U.todayStr();
    if (meta.lastSnapshot === today) return false;
    return writeSnapshot(today);
  }

  /** 强制存一份今天的快照（导入前用），会覆盖当天已有的快照 */
  function forceSnapshot() {
    var today = U.todayStr();
    meta.lastSnapshot = null;
    return writeSnapshot(today);
  }

  function writeSnapshot(today) {
    var all = readRaw('snapshots', {}) || {};
    all[today] = { at: U.nowIso(), data: payload() };
    var keys = Object.keys(all).sort();
    while (keys.length > SNAP_KEEP) delete all[keys.shift()];
    try {
      writeRaw('snapshots', all);
    } catch (e) {
      var ks = Object.keys(all).sort();
      if (ks.length <= 1) return false;
      delete all[ks[0]];
      try { writeRaw('snapshots', all); } catch (e2) { return false; }
    }
    meta.lastSnapshot = today;
    try { writeRaw('meta', meta); } catch (e) { /* 同理 */ }
    return true;
  }

  function restoreSnapshot(day) {
    var all = readRaw('snapshots', {}) || {};
    var item = all[day];
    if (!item || !U.isObj(item.data)) return false;
    applyAll(item.data);
    return true;
  }

  function countOf(d) {
    d = d || {};
    return {
      courses: (d.courses || []).length,
      plans: (d.plans || []).length,
      logs: d.fitness && d.fitness.logs ? d.fitness.logs.length : 0,
      body: (d.body || []).length,
      ideas: (d.ideas || []).length,
      exams: (d.exams || []).length
    };
  }

  /* ---------------- 导入 / 导出 ---------------- */

  function exportObject() {
    return {
      app: '冬墨',
      version: VERSION,
      exportedAt: U.nowIso(),
      data: payload()
    };
  }

  function markExported() {
    meta.lastExportAt = U.nowIso();
    try { writeRaw('meta', meta); } catch (e) { /* 同上 */ }
  }

  /** 返回 null 表示通过，返回字符串表示原因 */
  function validateImport(obj) {
    if (!U.isObj(obj)) return '文件内容不是有效的 JSON 对象';
    if (obj.app !== '冬墨') return '这不是冬墨的备份文件';
    var d = obj.data;
    if (!U.isObj(d)) return '备份里缺少数据主体';
    if (!U.isObj(d.settings)) return '缺少学期设置';
    if (!U.isArr(d.courses)) return '课程数据格式不对';
    if (!U.isArr(d.plans)) return '今日计划数据格式不对';
    if (!U.isObj(d.fitness)) return '健身数据格式不对';
    if (!U.isArr(d.body)) return '身体数据格式不对';
    if (U.isArr(d.courses) && d.courses.length && !U.isObj(d.courses[0])) return '课程条目格式不对';
    if (U.isArr(d.plans) && d.plans.length && !U.isObj(d.plans[0])) return '计划条目格式不对';
    if (d.ideas != null && !U.isArr(d.ideas)) return '拾念数据格式不对';
    if (d.exams != null && !U.isArr(d.exams)) return '考试数据格式不对';
    return null;
  }

  function importPreview(obj) {
    return countOf(obj && obj.data);
  }

  /**
   * 只补本地没有的：两边的数据包互传时，不冲掉本地的改动。
   * - 按 id 判重，并按业务指纹判重（课程）
   * - 对面删过的（删除记录里有）这边也删，这边删过的不再加回来
   * 返回各板块补了多少条。
   */
  function mergeData(remote) {
    var added = {
      courses: 0, plans: 0, body: 0, ideas: 0, exams: 0,
      logs: 0, weekPlan: 0, removed: 0
    };
    if (!U.isObj(remote)) return added;

    var touched = {};

    // 1) 先把对面删过的条目在这边删掉，并记进本地删除记录。
    //    没有这一步，一台删掉的课会被另一台的整份数据「复活」。
    var remoteDel = normalizeDeleted(remote.deleted);
    Object.keys(remoteDel).forEach(function (sec) {
      var ids = Object.keys(remoteDel[sec]);
      if (!ids.length) return;
      var list = listFor(sec);
      if (list) {
        for (var i = list.length - 1; i >= 0; i--) {
          if (list[i] && remoteDel[sec][list[i].id]) {
            list.splice(i, 1);
            added.removed++;
            touched[sec] = 1;
          }
        }
      }
      ids.forEach(function (id) { tombstone(sec, id); });
    });

    function seenOf(list) {
      var m = {};
      (list || []).forEach(function (x) { if (x && x.id) m[x.id] = true; });
      return m;
    }

    /**
     * 把对面多出来的补进来：
     * - 本地删除记录里有的，不加（那是这边主动删的）
     * - 给了 keyFn 的，按业务指纹判重（同一门课两端 id 不同也只留一条）
     */
    function addAll(list, normalized, bucket, sec, keyFn, sameFn) {
      var seen = seenOf(list);
      var seenKey = {};
      if (keyFn) (list || []).forEach(function (x) { if (x) seenKey[keyFn(x)] = true; });

      (normalized || []).forEach(function (x) {
        if (!x || !x.id || seen[x.id]) return;
        if (isTombstoned(sec, x.id)) return;
        if (keyFn) {
          var k = keyFn(x);
          if (!sameFn) {
            if (seenKey[k]) return;
            seenKey[k] = true;
          } else {
            // 有更细的判重（课程的周次交集）时，不能只按指纹一刀切
            var dup = false;
            for (var i = 0; i < list.length; i++) {
              if (list[i] && sameFn(list[i], x)) { dup = true; break; }
            }
            if (dup) return;
          }
        }
        list.push(x);
        seen[x.id] = true;
        added[bucket]++;
        touched[sec] = 1;
      });
    }

    addAll(state.courses, normalizeCourses(remote.courses), 'courses', 'courses', courseKey,
      function (a, b) { return courseKey(a) === courseKey(b) && weekTouch(a.weeks, b.weeks); });
    addAll(state.plans, normalizePlans(remote.plans), 'plans', 'plans');
    addAll(state.body, normalizeBodyList(remote.body), 'body', 'body');
    addAll(state.ideas, normalizeIdeas(remote.ideas), 'ideas', 'ideas');
    addAll(state.exams, normalizeExams(remote.exams), 'exams', 'exams');

    if (U.isObj(remote.fitness)) {
      var rf = normalizeFitness(remote.fitness);
      addAll(state.fitness.logs, rf.logs, 'logs', 'logs');

      // 周计划：只补「这边还是空的」那些天
      for (var d = 1; d <= 7; d++) {
        var mine = state.fitness.weekPlan[d] || state.fitness.weekPlan[String(d)];
        var theirs = rf.weekPlan[d] || rf.weekPlan[String(d)];
        if (!theirs || !theirs.exercises || !theirs.exercises.length) continue;
        if (mine && mine.exercises && mine.exercises.length) continue;
        state.fitness.weekPlan[d] = theirs;
        added.weekPlan++;
        touched.fitness = 1;
      }
    }

    // 2) 合并完顺手把本地历史重复理一遍（不写删除记录，免得两端互相删）
    try { dedupeCourses(); } catch (e) { /* 不挡合并 */ }

    Object.keys(touched).forEach(function (sec) {
      try {
        writeRaw(sec === 'logs' ? 'fitness' : sec, sec === 'logs' ? state.fitness : state[sec]);
      } catch (e) { /* 单个板块写失败不影响其他 */ }
    });
    try { writeRaw('deleted', state.deleted); } catch (e) { /* 同上 */ }

    meta.lastWriteAt = U.nowIso();
    try { writeRaw('meta', meta); } catch (e) { /* 同上 */ }
    emit('all');
    return added;
  }

  function applyAll(data) {
    state.settings = normalizeSettings(data.settings);
    state.courses = normalizeCourses(data.courses);
    state.plans = normalizePlans(data.plans);
    state.fitness = normalizeFitness(data.fitness);
    state.body = normalizeBodyList(data.body);
    state.ideas = normalizeIdeas(data.ideas);
    state.exams = normalizeExams(data.exams);
    // 整份替换：删除记录也换成包里那份；老包没有就清空，
    // 否则旧的删除记录会把新导入的同 id 条目误杀。
    state.deleted = normalizeDeleted(data.deleted);

    writeRaw('settings', state.settings);
    writeRaw('courses', state.courses);
    writeRaw('plans', state.plans);
    writeRaw('fitness', state.fitness);
    writeRaw('body', state.body);
    writeRaw('ideas', state.ideas);
    writeRaw('exams', state.exams);
    writeRaw('deleted', state.deleted);
    meta.lastWriteAt = U.nowIso();
    try { writeRaw('meta', meta); } catch (e) { /* 同上 */ }
    emit('all');
  }

  /* ---------------- 测试用 ---------------- */

  function reset() {
    state = { settings: null, courses: [], plans: [], fitness: null, body: [], ideas: [], exams: [], deleted: {} };
    meta = null;
    initialized = false;
    listeners = [];
  }

  function metaInfo() { return meta ? U.clone(meta) : null; }

  var U = DM.util;

  DM.store = {
    VERSION: VERSION,
    PREFIX: PREFIX,
    DEFAULT_SLOT_TIMES: DEFAULT_SLOT_TIMES,
    init: init,
    get: get,
    state: function () { return state; },
    save: save,
    on: on,
    emit: emit,
    payload: payload,
    snapshotList: snapshotList,
    takeSnapshotIfNeeded: takeSnapshotIfNeeded,
    forceSnapshot: forceSnapshot,
    restoreSnapshot: restoreSnapshot,
    exportObject: exportObject,
    markExported: markExported,
    validateImport: validateImport,
    importPreview: importPreview,
    applyAll: applyAll,
    mergeData: mergeData,
    removeById: removeById,
    restoreById: restoreById,
    isTombstoned: isTombstoned,
    tombstone: tombstone,
    untombstone: untombstone,
    courseKey: courseKey,
    dedupeCourses: dedupeCourses,
    takeDedupeNotice: takeDedupeNotice,
    normalizeDeleted: normalizeDeleted,
    countOf: countOf,
    metaInfo: metaInfo,
    reset: reset,
    ready: function () { return initialized; },
    // 规范化函数暴露给测试与其他页面复用
    normalizeCourse: normalizeCourse,
    normalizePlan: normalizePlan,
    normalizeLog: normalizeLog,
    normalizeBody: normalizeBody,
    normalizeSettings: normalizeSettings,
    normalizeFitness: normalizeFitness,
    normalizeWeeks: normalizeWeeks,
    normalizeIdea: normalizeIdea,
    normalizeIdeas: normalizeIdeas,
    normalizeExam: normalizeExam,
    normalizeExams: normalizeExams
  };
})(typeof window !== 'undefined' ? window : globalThis);
