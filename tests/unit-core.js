/* 冬墨 · 核心单元测试（Node）
 * 跑法：node tests/unit-core.js
 * 覆盖 util 的日期/周次/排序，store 的规范化/持久化/快照/导入校验。
 */
'use strict';

const path = require('path');

/* ---------- 环境：最小 localStorage ---------- */
function makeLS() {
  const m = new Map();
  return {
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); },
    key(i) { return Array.from(m.keys())[i] ?? null; },
    get length() { return m.size; }
  };
}

globalThis.localStorage = makeLS();
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'store.js'));

const U = globalThis.DM.util;
const S = globalThis.DM.store;

/* ---------- 迷你测试框架 ---------- */
let pass = 0;
const fails = [];

function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fails.push({ name, msg: e && e.message ? e.message : String(e) }); }
}

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((label || 'eq') + ' 期望 ' + b + '，实际 ' + a);
}

function ok(v, label) {
  if (!v) throw new Error(label || '期望为真');
}

function throws(fn, label) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  if (!threw) throw new Error(label || '期望抛错');
}

/* ================= util ================= */

t('dateStr / parseDate 往返', () => {
  eq(U.dateStr(new Date(2026, 11, 4)), '2026-12-04');
  const d = U.parseDate('2026-08-24');
  eq([d.getFullYear(), d.getMonth() + 1, d.getDate()], [2026, 8, 24]);
});

t('mondayOf 2026-12-04 = 2026-11-30', () => {
  eq(U.dateStr(U.mondayOf(new Date(2026, 11, 4))), '2026-11-30');
});

t('mondayOf 周日归到上一个周一', () => {
  // 2026-12-06 是周日
  eq(U.dateStr(U.mondayOf(new Date(2026, 11, 6))), '2026-11-30');
});

t('weekOf: 开学周为第 1 周', () => {
  eq(U.weekOf(new Date(2026, 7, 24), '2026-08-24'), 1);
  eq(U.weekOf(new Date(2026, 7, 30), '2026-08-24'), 1);
});

t('weekOf: 2026-12-04 是第 15 周', () => {
  eq(U.weekOf(new Date(2026, 11, 4), '2026-08-24'), 15);
});

t('weekDates(15) 覆盖 11-30 到 12-06', () => {
  const ds = U.weekDates('2026-08-24', 15).map(U.dateStr);
  eq(ds.length, 7);
  eq(ds[0], '2026-11-30');
  eq(ds[6], '2026-12-06');
});

t('addDays 跨月', () => {
  eq(U.dateStr(U.addDays(new Date(2026, 10, 30), 2)), '2026-12-02');
  eq(U.dateStr(U.addDays(new Date(2026, 0, 1), -1)), '2025-12-31');
});

t('hhmm 互转', () => {
  eq(U.hhmmToMin('08:55'), 535);
  eq(U.minToHHMM(535), '08:55');
  eq(U.minToHHMM(0), '00:00');
});

t('daysBetween', () => {
  eq(U.daysBetween(new Date(2026, 11, 1), new Date(2026, 11, 4)), 3);
  eq(U.daysBetween(new Date(2026, 11, 4), new Date(2026, 11, 1)), -3);
});

t('comparePlan: 未完成在前 → 重要在前 → 时间升序', () => {
  const a = { done: false, important: false, createdAt: '2026-12-04T01:00:00Z' };
  const b = { done: false, important: true, createdAt: '2026-12-04T02:00:00Z' };
  const c = { done: true, important: true, createdAt: '2026-12-04T00:00:00Z' };
  const d = { done: false, important: false, createdAt: '2026-12-04T00:30:00Z' };
  const sorted = [a, b, c, d].sort(U.comparePlan);
  eq(sorted.map((x) => x.createdAt), [
    '2026-12-04T02:00:00Z',
    '2026-12-04T00:30:00Z',
    '2026-12-04T01:00:00Z',
    '2026-12-04T00:00:00Z'
  ]);
});

t('esc 转义尖括号与引号', () => {
  eq(U.esc('<b>"x"&y</b>'), '&lt;b&gt;&quot;x&quot;&amp;y&lt;/b&gt;');
});

/* ================= store ================= */

function freshStore(seed) {
  globalThis.localStorage.clear();
  if (seed) globalThis.DM_SEED = seed; else delete globalThis.DM_SEED;
  S.reset();
  return S.init();
}

t('init 默认值：学期、12 个节次', () => {
  const st = freshStore();
  eq(st.settings.termStart, '2026-08-24');
  eq(st.settings.slotTimes.length, 12);
  eq(st.settings.slotTimes[0], '08:00');
  eq(st.settings.slotTimes[11], '21:45');
});

t('init 默认值：七天全休息，无记录', () => {
  const st = freshStore();
  for (let d = 1; d <= 7; d++) {
    ok(st.fitness.weekPlan[d], '第 ' + d + ' 天存在');
    eq(st.fitness.weekPlan[d].rest, true, '第 ' + d + ' 天是休息');
  }
  eq(st.fitness.logs.length, 0);
  eq(st.courses.length, 0);
  eq(st.plans.length, 0);
  eq(st.body.length, 0);
});

t('save 写入 localStorage 并用 init 读回', () => {
  const st = freshStore();
  st.courses.push({
    id: 'c1', name: '马克思主义基本原理', teacher: '董柯', location: '3号楼-615',
    day: 1, startSlot: 1, endSlot: 2, weeks: [1, 2, 3], note: '课号039'
  });
  S.save('courses');
  ok(globalThis.localStorage.getItem('dongmo:courses'), '键已写入');

  S.reset();
  const st2 = S.init();
  eq(st2.courses.length, 1);
  eq(st2.courses[0].name, '马克思主义基本原理');
  eq(st2.courses[0].weeks, [1, 2, 3]);
});

t('normalizeCourse：缺课名返回 null', () => {
  eq(S.normalizeCourse({ name: '' }), null);
  eq(S.normalizeCourse({ day: 1 }), null);
});

t('normalizeCourse：endSlot 小于 startSlot 自动修正', () => {
  const c = S.normalizeCourse({ name: '测试', day: 2, startSlot: 5, endSlot: 3 });
  eq(c.startSlot, 5);
  eq(c.endSlot, 5);
});

t('normalizeCourse：超出范围的星期与节次被夹住', () => {
  const c = S.normalizeCourse({ name: '测试', day: 9, startSlot: 0, endSlot: 99 });
  eq(c.day, 7);
  eq(c.startSlot, 1);
  eq(c.endSlot, 12);
});

t('normalizeWeeks：去重、排序、过滤越界', () => {
  eq(S.normalizeWeeks([3, 1, 3, 0, 99, '2']), [1, 2, 3]);
  eq(S.normalizeWeeks(null), []);
});

t('normalizePlan：缺文字返回 null，有文字补默认字段', () => {
  eq(S.normalizePlan({ text: '  ' }), null);
  const p = S.normalizePlan({ text: '交作业' });
  ok(p.id, '有 id');
  ok(p.createdAt, '有创建时间');
  eq(p.done, false);
  eq(p.important, false);
});

t('normalizeBody：体重非法返回 null，正常保留一位小数', () => {
  eq(S.normalizeBody({ date: '2026-12-04', weight: 0 }), null);
  eq(S.normalizeBody({ date: '2026-12-04', weight: 'abc' }), null);
  const b = S.normalizeBody({ date: '2026-12-04', weight: '68.44', waist: '82.25' });
  eq(b.weight, 68.4);
  eq(b.waist, 82.3);
});

t('validateImport：各类错误都有明确原因', () => {
  ok(S.validateImport(null), 'null 被拒');
  ok(S.validateImport({ app: '别的' }), '非冬墨被拒');
  ok(S.validateImport({ app: '冬墨' }), '缺 data 被拒');
  ok(S.validateImport({ app: '冬墨', data: { settings: {} } }), '缺段被拒');
  eq(S.validateImport({
    app: '冬墨', data: { settings: {}, courses: [], plans: [], fitness: {}, body: [] }
  }), null, '完整结构通过');
});

t('exportObject 结构正确', () => {
  freshStore();
  const o = S.exportObject();
  eq(o.app, '冬墨');
  eq(o.version, 1);
  ok(o.exportedAt, '有导出时间');
  ok(o.data && o.data.settings && o.data.fitness, '有五个段');
  eq(S.importPreview(o).courses, 0);
});

t('快照：同一天只生成一次，可列出与恢复', () => {
  freshStore();
  S.get('courses').push({ id: 'c1', name: '课A', day: 1, startSlot: 1, endSlot: 2, weeks: [] });
  S.save('courses');

  const first = S.takeSnapshotIfNeeded('2026-12-04');
  const second = S.takeSnapshotIfNeeded('2026-12-04');
  eq(first, true, '第一次生成');
  eq(second, false, '同一天不重复');

  const list = S.snapshotList();
  eq(list.length, 1);
  eq(list[0].date, '2026-12-04');
  eq(list[0].counts.courses, 1);

  S.get('courses').length = 0;
  S.save('courses');
  eq(S.restoreSnapshot('2026-12-04'), true, '恢复成功');
  eq(S.get('courses').length, 1, '课程回来了');
});

t('快照：最多保留 7 天', () => {
  freshStore();
  for (let i = 1; i <= 9; i++) {
    S.takeSnapshotIfNeeded('2026-12-' + String(i).padStart(2, '0'));
  }
  const list = S.snapshotList();
  eq(list.length, 7, '保留 7 条');
  eq(list[0].date, '2026-12-03', '最旧是第 3 天');
});

t('种子导入：只在首次且课程为空时生效', () => {
  const seed = {
    term: { name: '2026-2027-1', startDate: '2026-08-24' },
    courses: [{ name: '种子课', day: 3, startSlot: 1, endSlot: 2, weeks: [1] }]
  };
  const st = freshStore(seed);
  eq(st.courses.length, 1);
  eq(st.courses[0].name, '种子课');

  // 删光后再次 init，不应重新灌入
  S.get('courses').length = 0;
  S.save('courses');
  S.reset();
  const st2 = S.init();
  eq(st2.courses.length, 0, '删掉后不会复活');
});

t('写入失败时抛 STORAGE_WRITE_FAILED', () => {
  freshStore();
  const real = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  throws(() => S.save('plans'), '应抛错');
  globalThis.localStorage.setItem = real;
});

/* ---------- 汇总 ---------- */
console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
