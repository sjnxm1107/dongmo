/* 冬墨 · 课程与日期逻辑测试（Node）
 * 跑法：node tests/unit-logic.js
 * 覆盖周次过滤、冲突判断、今日课程、课程状态、周次区间文本。
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
globalThis.localStorage = (function () {
  const m = new Map();
  return {
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); },
    key(i) { return Array.from(m.keys())[i] ?? null; },
    get length() { return m.size; }
  };
})();
delete globalThis.DM;
delete globalThis.DM_SEED;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'logic.js'));
require(path.join(JS, 'seed.js'));

const U = globalThis.DM.util;
const L = globalThis.DM.logic;
const SEED = globalThis.DM_SEED;

let pass = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fails.push({ name, msg: (e && e.message) || String(e) }); }
}
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || 'eq') + ' 期望 ' + y + '，实际 ' + x);
}
function ok(v, label) { if (!v) throw new Error(label || '期望为真'); }

const SETTINGS = {
  termName: '2026-2027-1',
  termStart: '2026-08-24',
  slotTimes: ['08:00', '08:55', '10:00', '10:55', '14:00', '14:55', '16:00', '16:55', '19:00', '19:55', '20:50', '21:45']
};

/* ---------- 种子数据 ---------- */

t('种子数据可用：23 门课，学期 2026-2027-1', () => {
  ok(SEED && SEED.courses, '有种子');
  eq(SEED.courses.length, 23);
  eq(SEED.term.name, '2026-2027-1');
  eq(SEED.term.startDate, '2026-08-24');
});

t('周次过滤：第 1/8/15 周课程数分别为 16/19/6', () => {
  eq(L.coursesOfWeek(SEED.courses, 1).length, 16);
  eq(L.coursesOfWeek(SEED.courses, 8).length, 19);
  eq(L.coursesOfWeek(SEED.courses, 15).length, 6);
});

t('只在前 8 周上的课，第 9 周不出现', () => {
  const eighth = L.coursesOfWeek(SEED.courses, 8).map((c) => c.name);
  const ninth = L.coursesOfWeek(SEED.courses, 9).map((c) => c.name);
  const onlyFirst8 = eighth.filter((n) => ninth.indexOf(n) < 0);
  ok(onlyFirst8.length > 0, '存在只上前 8 周的课');
  onlyFirst8.forEach((n) => {
    const c = SEED.courses.find((x) => x.name === n);
    ok(c.weeks.length > 0 && Math.max.apply(null, c.weeks) <= 8, n + ' 的周次都应 ≤ 8');
  });
});

t('第 15 周周五（day=5）有两门课，按节次升序', () => {
  const fri = L.coursesOfWeek(SEED.courses, 15).filter((c) => c.day === 5);
  eq(fri.length, 2);
  eq(fri.map((c) => c.name), ['大学英语A（Ⅲ）', '中国共产党历史']);
  eq(fri.map((c) => c.startSlot), [1, 3]);
});

t('coursesOn 2026-12-04（周五）返回这两门', () => {
  const list = L.coursesOn(SEED.courses, SETTINGS, new Date(2026, 11, 4));
  eq(list.length, 2);
  eq(list[0].name, '大学英语A（Ⅲ）');
});

t('coursesOn 周六（2026-12-05）为空', () => {
  eq(L.coursesOn(SEED.courses, SETTINGS, new Date(2026, 11, 5)).length, 0);
});

t('dayIndex：周日=7，周一=1', () => {
  eq(L.dayIndex(new Date(2026, 11, 6)), 7);   // 周日
  eq(L.dayIndex(new Date(2026, 11, 7)), 1);   // 下周一
});

/* ---------- 冲突 ---------- */

const A = { id: 'a1', day: 1, startSlot: 1, endSlot: 2, weeks: [1, 2, 3] };
const B = { id: 'b1', day: 1, startSlot: 2, endSlot: 3, weeks: [3, 4] };
const C = { id: 'c1', day: 1, startSlot: 1, endSlot: 2, weeks: [9, 10] };
const D = { id: 'd1', day: 2, startSlot: 1, endSlot: 2, weeks: [1, 2, 3] };
const E = { id: 'e1', day: 1, startSlot: 3, endSlot: 4, weeks: [1, 2, 3] };

t('同天相邻节次算重叠（1-2 与 2-3）', () => eq(L.overlaps(A, B), true));
t('同天不同周次不算重叠', () => eq(L.overlaps(A, C), false));
t('不同天不算重叠', () => eq(L.overlaps(A, D), false));
t('同天不挨着的节次不算重叠', () => eq(L.overlaps(A, E), false));

t('每周的课与任何有周次的课都重叠', () => {
  eq(L.overlaps({ day: 1, startSlot: 1, endSlot: 1, weeks: [] }, C), true);
});

t('findOverlap 跳过自身', () => {
  const list = [A, B];
  eq(L.findOverlap(list, A, A.id), B, '排除第一个后命中第二个');
  eq(L.findOverlap([A], A, A.id), null, '只剩自己时不冲突');
});

/* ---------- 状态 ---------- */

const early = { day: 5, startSlot: 1, endSlot: 2, weeks: [] };   // 08:00–09:40

t('courseMinutes 08:00 第 1-2 节 = 480–580', () => {
  const m = L.courseMinutes(early, SETTINGS);
  eq(m.start, 480);
  eq(m.end, 580);
});

t('courseStatus：开始前 next / 课中 now / 结束后 done', () => {
  eq(L.courseStatus(early, SETTINGS, new Date(2026, 11, 4, 7, 30)), 'next');
  eq(L.courseStatus(early, SETTINGS, new Date(2026, 11, 4, 8, 10)), 'now');
  eq(L.courseStatus(early, SETTINGS, new Date(2026, 11, 4, 8, 55)), 'now');
  eq(L.courseStatus(early, SETTINGS, new Date(2026, 11, 4, 9, 41)), 'done');
});

t('minutesUntil 计算距离', () => {
  eq(L.minutesUntil(early, SETTINGS, new Date(2026, 11, 4, 7, 0)), 60);
});

/* ---------- 文本 ---------- */

t('ranges 压缩周次', () => {
  eq(U.ranges([1, 2, 3, 5]), '1-3、5');
  eq(U.ranges([4]), '4');
  eq(U.ranges([]), '');
  eq(U.ranges([10, 9, 8, 2]), '2、8-10');
});

/* ---------- 表单校验 ---------- */

t('validateCourse：正常数据通过', () => {
  eq(L.validateCourse({ name: '课', day: 3, startSlot: 1, endSlot: 2 }), null);
});

t('validateCourse：课名为空或全空格被拦', () => {
  eq(L.validateCourse({ name: '', day: 1, startSlot: 1, endSlot: 1 }), '课名不能为空');
  eq(L.validateCourse({ name: '   ', day: 1, startSlot: 1, endSlot: 1 }), '课名不能为空');
});

t('validateCourse：结束节次小于起始节次被拦', () => {
  eq(L.validateCourse({ name: '课', day: 1, startSlot: 5, endSlot: 3 }), '结束节次不能小于起始节次');
});

t('validateCourse：越界星期与节次被拦', () => {
  ok(L.validateCourse({ name: '课', day: 9, startSlot: 1, endSlot: 1 }), '星期 9 应被拦');
  ok(L.validateCourse({ name: '课', day: 1, startSlot: 0, endSlot: 1 }), '节次 0 应被拦');
  ok(L.validateCourse({ name: '课', day: 1, startSlot: 1, endSlot: 13 }), '节次 13 应被拦');
});

/* ---------- v1.1 新增：当前课程与时长 ---------- */

const FRIDAY = new Date(2026, 11, 4);
const ENG = {
  id: 'c-eng', name: '大学英语A（Ⅲ）', teacher: '佐媛', location: '3号楼-209',
  day: 5, startSlot: 1, endSlot: 2, weeks: [], note: ''
};

t('fmtLeft：分钟 / 小时 / 小时加分钟', () => {
  eq(L.fmtLeft(25), '25 分钟');
  eq(L.fmtLeft(60), '1 小时');
  eq(L.fmtLeft(80), '1 小时 20 分钟');
  eq(L.fmtLeft(0), '0 分钟');
  eq(L.fmtLeft(-5), '0 分钟');
});

t('coursesAt：课中返回这门课', () => {
  const r = L.coursesAt([ENG], SETTINGS, new Date(2026, 11, 4, 8, 30));
  eq(r.length, 1);
  eq(r[0].name, '大学英语A（Ⅲ）');
});

t('coursesAt：下课后不返回', () => {
  eq(L.coursesAt([ENG], SETTINGS, new Date(2026, 11, 4, 9, 50)).length, 0);
});

t('coursesAt：上课前一分钟不返回', () => {
  eq(L.coursesAt([ENG], SETTINGS, new Date(2026, 11, 4, 7, 59)).length, 0);
});

t('courseBanner：上课中显示「正在上」和「还剩」', () => {
  const b = L.courseBanner([ENG], SETTINGS, new Date(2026, 11, 4, 8, 30));
  eq(b.state, 'now');
  ok(b.text.indexOf('正在上') === 0, '开头是正在上');
  ok(b.text.indexOf('还剩') > 0, '带还剩');
  ok(b.text.indexOf('3号楼-209') > 0, '带教室');
});

t('courseBanner：课前显示「下一节」', () => {
  const b = L.courseBanner([ENG], SETTINGS, new Date(2026, 11, 4, 7, 0));
  eq(b.state, 'next');
  ok(b.text.indexOf('下一节') === 0, '开头是下一节');
  ok(b.text.indexOf('08:00') > 0, '带上课时间');
});

t('courseBanner：都上完了', () => {
  const b = L.courseBanner([ENG], SETTINGS, new Date(2026, 11, 4, 20, 0));
  eq(b.state, 'done');
  eq(b.text, '今天的课上完了');
});

t('courseBanner：今天没课', () => {
  const b = L.courseBanner([], SETTINGS, new Date(2026, 11, 4, 8, 30));
  eq(b.state, 'none');
  eq(b.text, '今天没课');
});

t('courseBanner：周六不显示周五的课', () => {
  const b = L.courseBanner([ENG], SETTINGS, new Date(2026, 11, 5, 8, 30));
  eq(b.state, 'none');
});

t('courseBanner：两门课同时上时优先显示正在上的那门', () => {
  const other = {
    id: 'c-other', name: '中国共产党历史', day: 5, startSlot: 1, endSlot: 3, weeks: [], location: '2号楼-400'
  };
  const b = L.courseBanner([ENG, other], SETTINGS, new Date(2026, 11, 4, 9, 0));
  eq(b.state, 'now');
  ok(b.text.indexOf('大学英语A') > 0 || b.text.indexOf('中国共产党历史') > 0);
});

t('durationSeries：只留有时长的，按日期升序', () => {
  const logs = [
    { date: '2026-12-03', minutes: 50 },
    { date: '2026-12-01', minutes: null },
    { date: '2026-12-02', minutes: 45 },
    { date: '2026-12-04', minutes: 0 }
  ];
  const s = L.durationSeries(logs);
  eq(s.map(x => x.date), ['2026-12-02', '2026-12-03']);
  eq(s.map(x => x.minutes), [45, 50]);
});

t('durationSeries：空输入返回空数组', () => {
  eq(L.durationSeries([]), []);
  eq(L.durationSeries(null), []);
});

t('bodyMetric：取指定指标并跳过没填的', () => {
  const body = [
    { date: '2026-12-01', weight: 69, waist: null },
    { date: '2026-12-03', weight: 68.5, waist: 82 },
    { date: '2026-12-04', weight: 68, waist: 81.5 }
  ];
  eq(L.bodyMetric(body, 'weight').length, 3);
  eq(L.bodyMetric(body, 'waist').length, 2);
  eq(L.bodyMetric(body, 'waist')[0].value, 82);
  eq(L.bodyMetric(body, 'chest').length, 0);
});

/* ---------- v1.2：特殊时间规则 ---------- */

const HUIWEN34 = {
  id: 'c-hw34', name: '电子政务', teacher: '王丽丽', location: '汇文楼-463',
  day: 1, startSlot: 3, endSlot: 4, weeks: [], note: ''
};
const NORMAL34 = {
  id: 'c-n34', name: '程序设计基础', teacher: '欧阳鹏', location: '1号楼-4i',
  day: 2, startSlot: 3, endSlot: 4, weeks: [], note: ''
};
const HUIWEN12 = {
  id: 'c-hw12', name: '龙江记忆', teacher: '朱天梅', location: '汇文楼-646',
  day: 4, startSlot: 1, endSlot: 2, weeks: [], note: ''
};

t('timeRule：汇文楼 + 3-4 节命中 10:20-11:55', () => {
  const r = L.timeRule(HUIWEN34);
  ok(r, '应命中');
  eq(r.start, '10:20');
  eq(r.end, '11:55');
});

t('timeRule：汇文楼但只有 1-2 节，不命中', () => {
  eq(L.timeRule(HUIWEN12), null);
});

t('timeRule：3-4 节但不在汇文楼，不命中', () => {
  eq(L.timeRule(NORMAL34), null);
});

t('timeRule：location 为空不报错', () => {
  eq(L.timeRule({ startSlot: 3, endSlot: 4 }), null);
});

t('courseSpan：命中规则用 10:20-11:55', () => {
  const sp = L.courseSpan(HUIWEN34, SETTINGS);
  eq(sp.start, 620);
  eq(sp.end, 715);
  eq(sp.custom, true);
});

t('courseSpan：没命中按节次表，10:00-11:40', () => {
  const sp = L.courseSpan(NORMAL34, SETTINGS);
  eq(sp.start, 600);
  eq(sp.end, 700);
  eq(sp.custom, false);
});

t('coursesAt：10:10 汇文楼 3-4 节还没开始', () => {
  eq(L.coursesAt([HUIWEN34], SETTINGS, new Date(2026, 11, 7, 10, 10)).length, 0);
});

t('coursesAt：10:30 汇文楼 3-4 节在上课', () => {
  eq(L.coursesAt([HUIWEN34], SETTINGS, new Date(2026, 11, 7, 10, 30)).length, 1);
});

t('coursesAt：普通 3-4 节 10:10 已经在上了', () => {
  eq(L.coursesAt([NORMAL34], SETTINGS, new Date(2026, 11, 8, 10, 10)).length, 1);
});

t('coursesAt：11:45 汇文楼那节还在上（普通课已下课）', () => {
  eq(L.coursesAt([HUIWEN34], SETTINGS, new Date(2026, 11, 7, 11, 45)).length, 1);
  eq(L.coursesAt([NORMAL34], SETTINGS, new Date(2026, 11, 8, 11, 45)).length, 0);
});

t('courseBanner：命中规则的课，「下一节」显示 10:20 而不是 10:00', () => {
  const b = L.courseBanner([HUIWEN34], SETTINGS, new Date(2026, 11, 7, 9, 0));
  eq(b.state, 'next');
  ok(b.text.indexOf('10:20') > 0, '应显示 10:20，实际：' + b.text);
});

t('courseStatus：命中规则后 09:50 是 next，10:30 是 now', () => {
  eq(L.courseStatus(HUIWEN34, SETTINGS, new Date(2026, 11, 7, 9, 50)), 'next');
  eq(L.courseStatus(HUIWEN34, SETTINGS, new Date(2026, 11, 7, 10, 30)), 'now');
});

/* ---------- v1.4：体脂公式 ---------- */

t('bodyFatOf：48kg / 173cm / 20 岁男 ≈ 7.6%', () => {
  eq(L.bodyFatOf(48, 173, 20, 1), 7.6);
});

t('bodyFatOf：缺身高或体重返回 null', () => {
  eq(L.bodyFatOf(48, null, 20, 1), null);
  eq(L.bodyFatOf(null, 173, 20, 1), null);
});

t('bodyFatOf：同样身高体重，女性比男性高', () => {
  const m = L.bodyFatOf(60, 175, 25, 1);
  const f = L.bodyFatOf(60, 175, 25, 0);
  ok(f > m, '女性应更高，男 ' + m + ' 女 ' + f);
});

/* ---------- 汇总 ---------- */
console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
