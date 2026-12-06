/* 冬墨 · 数据层
 * 只负责：读 / 写 / 规范化 / 快照 / 导入校验。不碰 DOM。
 * 在 Node 里跑测试时，root.localStorage 由测试注入。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var PREFIX = 'dongmo:';
  var VERSION = 1;
  var SECTIONS = ['settings', 'courses', 'plans', 'fitness', 'body', 'ideas', 'exams'];
  var SNAP_KEEP = 7;

  var DEFAULT_SLOT_TIMES = [
    '08:00', '08:55', '10:00', '10:55', '14:00', '14:55',
    '16:00', '16:55', '19:00', '19:55', '20:50', '21:45'
  ];

  var state = { settings: null, courses: [], plans: [], fitness: null, body: [], ideas: [], exams: [] };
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

    initialized = true;
    return state;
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
      exams: U.clone(state.exams)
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
   * 只补本地没有的（按 id 判重）：两边的数据包互传时，不冲掉本地的改动。
   * 注意：这边删掉的条目，如果对面那份里还有，会被加回来（没有删除记录）。
   * 返回各板块补了多少条。
   */
  function mergeData(remote) {
    var added = { courses: 0, plans: 0, body: 0, ideas: 0, exams: 0, logs: 0, weekPlan: 0 };
    if (!U.isObj(remote)) return added;

    function seenOf(list) {
      var m = {};
      (list || []).forEach(function (x) { if (x && x.id) m[x.id] = true; });
      return m;
    }

    function addAll(list, normalized, bucket) {
      var seen = seenOf(list);
      (normalized || []).forEach(function (x) {
        if (!x || !x.id || seen[x.id]) return;
        list.push(x);
        seen[x.id] = true;
        added[bucket]++;
      });
    }

    addAll(state.courses, normalizeCourses(remote.courses), 'courses');
    addAll(state.plans, normalizePlans(remote.plans), 'plans');
    addAll(state.body, normalizeBodyList(remote.body), 'body');
    addAll(state.ideas, normalizeIdeas(remote.ideas), 'ideas');
    addAll(state.exams, normalizeExams(remote.exams), 'exams');

    if (U.isObj(remote.fitness)) {
      var rf = normalizeFitness(remote.fitness);
      addAll(state.fitness.logs, rf.logs, 'logs');

      // 周计划：只补「这边还是空的」那些天
      for (var d = 1; d <= 7; d++) {
        var mine = state.fitness.weekPlan[d] || state.fitness.weekPlan[String(d)];
        var theirs = rf.weekPlan[d] || rf.weekPlan[String(d)];
        if (!theirs || !theirs.exercises || !theirs.exercises.length) continue;
        if (mine && mine.exercises && mine.exercises.length) continue;
        state.fitness.weekPlan[d] = theirs;
        added.weekPlan++;
      }
    }

    if (added.courses) writeRaw('courses', state.courses);
    if (added.plans) writeRaw('plans', state.plans);
    if (added.body) writeRaw('body', state.body);
    if (added.ideas) writeRaw('ideas', state.ideas);
    if (added.exams) writeRaw('exams', state.exams);
    if (added.logs || added.weekPlan) writeRaw('fitness', state.fitness);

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

    writeRaw('settings', state.settings);
    writeRaw('courses', state.courses);
    writeRaw('plans', state.plans);
    writeRaw('fitness', state.fitness);
    writeRaw('body', state.body);
    writeRaw('ideas', state.ideas);
    writeRaw('exams', state.exams);
    meta.lastWriteAt = U.nowIso();
    try { writeRaw('meta', meta); } catch (e) { /* 同上 */ }
    emit('all');
  }

  /* ---------------- 测试用 ---------------- */

  function reset() {
    state = { settings: null, courses: [], plans: [], fitness: null, body: [], ideas: [], exams: [] };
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
