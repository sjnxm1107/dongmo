/* 冬墨 · 健身逻辑测试（Node）
 * 跑法：node tests/unit-fitness.js
 * 覆盖今日训练、打卡统计、体重序列与曲线坐标。
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'logic.js'));

const U = globalThis.DM.util;
const L = globalThis.DM.logic;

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

function day(label, ex) {
  return { label: label, rest: false, exercises: ex || [{ name: '深蹲', sets: 4, reps: '8' }] };
}
function fitness(wp) {
  const base = { weekPlan: {}, logs: [] };
  for (let i = 1; i <= 7; i++) base.weekPlan[i] = { label: '', rest: true, exercises: [] };
  Object.keys(wp || {}).forEach(k => { base.weekPlan[k] = wp[k]; });
  return base;
}

/* 2026-12-04 是周五（dayIdx 5） */

t('dayPlan：没有模板的日子是休息', () => {
  const f = fitness({});
  const d = L.dayPlan(f, 5);
  eq(d.rest, true);
  eq(d.exercises, []);
});

t('dayPlan：有动作的日子自动不是休息', () => {
  const f = fitness({ 5: day('腿') });
  const d = L.dayPlan(f, 5);
  eq(d.rest, false);
  eq(d.label, '腿');
  eq(d.exercises.length, 1);
});

t('dayPlan：rest 为 false 但没有动作，按休息算', () => {
  const f = fitness({ 5: { label: '腿', rest: false, exercises: [] } });
  eq(L.dayPlan(f, 5).rest, true);
});

t('todayWorkout：周五取第 5 天', () => {
  const f = fitness({ 5: day('腿') });
  const w = L.todayWorkout(f, new Date(2026, 11, 4));
  eq(w.dayIdx, 5);
  eq(w.label, '腿');
  eq(w.rest, false);
});

t('todayWorkout：周日取第 7 天', () => {
  const f = fitness({ 7: day('有氧') });
  const w = L.todayWorkout(f, new Date(2026, 11, 6));
  eq(w.dayIdx, 7);
  eq(w.label, '有氧');
});

/* ---------- 打卡统计 ---------- */

const logs = [
  { date: '2026-11-30', label: '推' },   // 周一
  { date: '2026-12-02', label: '拉' },   // 周三
  { date: '2026-12-04', label: '腿' },   // 周五
  { date: '2026-11-28', label: '腿' }    // 上周六
];

t('checkedIn：当天有记录为真', () => {
  eq(L.checkedIn(logs, '2026-12-04'), true);
  eq(L.checkedIn(logs, '2026-12-03'), false);
});

t('weekRange：周一到周日', () => {
  eq(L.weekRange(new Date(2026, 11, 4)), { from: '2026-11-30', to: '2026-12-06' });
});

t('countInWeek：本周 3 次（不含上周六）', () => {
  eq(L.countInWeek(logs, new Date(2026, 11, 4)), 3);
});

t('daysSinceLast：今天练过为 0', () => {
  eq(L.daysSinceLast(logs, new Date(2026, 11, 4)), 0);
});

t('daysSinceLast：12-01 距最近一次（11-30）为 1 天', () => {
  eq(L.daysSinceLast(logs, new Date(2026, 11, 1)), 1);
});

t('daysSinceLast：没有记录返回 null', () => {
  eq(L.daysSinceLast([], new Date(2026, 11, 4)), null);
});

t('daysSinceLast：忽略未来记录', () => {
  const l = [{ date: '2026-12-10' }, { date: '2026-12-02' }];
  eq(L.daysSinceLast(l, new Date(2026, 11, 4)), 2);
});

/* ---------- 体重 ---------- */

const body = [
  { date: '2026-11-01', weight: 70.0 },
  { date: '2026-11-15', weight: 69.0 },
  { date: '2026-12-02', weight: 68.4 },
  { date: '2026-12-04', weight: 68.0 }
];

t('bodyLast：取最新一条', () => {
  const b = L.bodyLast(body);
  eq(b.date, '2026-12-04');
  eq(b.weight, 68.0);
});

t('bodyLast：空数据返回 null', () => {
  eq(L.bodyLast([]), null);
});

t('bodyDelta：与上一次差 -0.4', () => {
  eq(L.bodyDelta(body), -0.4);
});

t('bodyDelta：只有一条时为 null', () => {
  eq(L.bodyDelta([{ date: '2026-12-04', weight: 68 }]), null);
});

t('bodySeries：近 30 天只保留区间内的点', () => {
  const s = L.bodySeries(body, 30, new Date(2026, 11, 4));
  eq(s.map(p => p.date), ['2026-11-15', '2026-12-02', '2026-12-04']);
});

t('bodySeries：不传天数返回全部', () => {
  eq(L.bodySeries(body, 0, new Date(2026, 11, 4)).length, 4);
});

t('bodySeries：乱序输入也会按日期排好', () => {
  const s = L.bodySeries([body[2], body[0], body[3]], 0, new Date(2026, 11, 4));
  eq(s.map(p => p.date), ['2026-11-01', '2026-12-02', '2026-12-04']);
});

/* ---------- 曲线 ---------- */

t('chartPath：两个点连成一条线，坐标在画布内', () => {
  const g = L.chartPath(L.bodySeries(body, 0, new Date(2026, 11, 4)), 600, 180, 20);
  eq(g.dots.length, 4);
  ok(g.line.indexOf('M') === 0, '以 M 开头');
  ok(g.line.indexOf('L') > 0, '含折线段');
  g.dots.forEach(d => {
    ok(d.x >= 20 && d.x <= 580, 'x 在 padding 内: ' + d.x);
    ok(d.y >= 20 && d.y <= 160, 'y 在 padding 内: ' + d.y);
  });
});

t('chartPath：单点落在水平中间', () => {
  const g = L.chartPath([{ date: '2026-12-04', weight: 68 }], 600, 180, 20);
  eq(g.dots.length, 1);
  eq(g.dots[0].x, 300);
});

t('chartPath：空序列返回空', () => {
  const g = L.chartPath([], 600, 180, 20);
  eq(g.dots.length, 0);
  eq(g.line, '');
});

t('chartPath：体重相同时不除零', () => {
  const g = L.chartPath([
    { date: '2026-12-03', weight: 68 },
    { date: '2026-12-04', weight: 68 }
  ], 600, 180, 20);
  eq(g.dots.length, 2);
  ok(isFinite(g.dots[0].y), 'y 是有限数');
  ok(isFinite(g.dots[1].y), 'y 是有限数');
});

/* ---------- 汇总 ---------- */
console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
