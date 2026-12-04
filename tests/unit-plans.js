/* 冬墨 · 今日计划逻辑测试（Node）
 * 跑法：node tests/unit-plans.js
 * 覆盖排序、进度、跨天结转的幂等与边界。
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

function mk(o) {
  return Object.assign({
    id: U.uid('p'), date: '2026-12-04', text: 'x', dueNote: '',
    important: false, done: false, doneAt: null,
    createdAt: '2026-12-04T01:00:00.000Z', rolled: false, carriedFrom: null
  }, o);
}

/* ---------- 排序 ---------- */

t('未完成排在已完成前面', () => {
  const list = [
    mk({ text: 'A', done: true, doneAt: '2026-12-04T09:00:00Z' }),
    mk({ text: 'B', done: false })
  ];
  eq(L.plansOn(list, '2026-12-04').map(x => x.text), ['B', 'A']);
});

t('未完成里重要的排最前', () => {
  const list = [
    mk({ text: '普通1', createdAt: '2026-12-04T01:00:00Z' }),
    mk({ text: '重要', important: true, createdAt: '2026-12-04T05:00:00Z' }),
    mk({ text: '普通2', createdAt: '2026-12-04T02:00:00Z' })
  ];
  eq(L.plansOn(list, '2026-12-04').map(x => x.text), ['重要', '普通1', '普通2']);
});

t('同组内按添加时间升序', () => {
  const list = [
    mk({ text: '晚', createdAt: '2026-12-04T03:00:00Z' }),
    mk({ text: '早', createdAt: '2026-12-04T01:00:00Z' })
  ];
  eq(L.plansOn(list, '2026-12-04').map(x => x.text), ['早', '晚']);
});

t('只取指定日期的条目', () => {
  const list = [
    mk({ text: '今天', date: '2026-12-04' }),
    mk({ text: '昨天', date: '2026-12-03' })
  ];
  eq(L.plansOn(list, '2026-12-04').length, 1);
  eq(L.plansOn(list, '2026-12-04')[0].text, '今天');
});

/* ---------- 进度 ---------- */

t('planProgress：2/5 = 40%', () => {
  const list = [mk({ done: true }), mk({ done: true }), mk({}), mk({}), mk({})];
  eq(L.planProgress(list), { total: 5, done: 2, percent: 40 });
});

t('planProgress：空列表为 0%，不除零', () => {
  eq(L.planProgress([]), { total: 0, done: 0, percent: 0 });
});

/* ---------- 结转 ---------- */

t('结转：昨天未完成的带到今天并标记来源', () => {
  const plans = [
    mk({ text: '没做完', date: '2026-12-03', id: 'p1' }),
    mk({ text: '做完了', date: '2026-12-03', done: true, id: 'p2' })
  ];
  const n = L.rollover(plans, '2026-12-04', '2026-12-03');
  eq(n, 1, '只带 1 条');
  const today = L.plansOn(plans, '2026-12-04');
  eq(today.length, 1);
  eq(today[0].text, '没做完');
  eq(today[0].carriedFrom, '2026-12-03');
  eq(today[0].done, false);
});

t('结转：源条目被标记 rolled', () => {
  const plans = [mk({ text: 'A', date: '2026-12-03', id: 'p1' })];
  L.rollover(plans, '2026-12-04', '2026-12-03');
  const src = plans.find(p => p.id === 'p1');
  eq(src.rolled, true);
});

t('结转：同一天重复执行不重复新增（幂等）', () => {
  const plans = [mk({ text: 'A', date: '2026-12-03', id: 'p1' })];
  const n1 = L.rollover(plans, '2026-12-04', '2026-12-03');
  const n2 = L.rollover(plans, '2026-12-04', '2026-12-03');
  const n3 = L.rollover(plans, '2026-12-04', '2026-12-03');
  eq(n1, 1);
  eq(n2, 0);
  eq(n3, 0);
  eq(L.plansOn(plans, '2026-12-04').length, 1, '今天仍只有 1 条');
});

t('结转：即使 rolled 被重置，靠内容查重也不重复', () => {
  const plans = [mk({ text: 'A', date: '2026-12-03', id: 'p1' })];
  L.rollover(plans, '2026-12-04', '2026-12-03');
  plans.find(p => p.id === 'p1').rolled = false;   // 模拟脏数据
  const n = L.rollover(plans, '2026-12-04', '2026-12-03');
  eq(n, 0, '内容相同的已存在，不再新增');
  eq(L.plansOn(plans, '2026-12-04').length, 1);
});

t('结转：重要标记一起带过来', () => {
  const plans = [mk({ text: '要紧事', date: '2026-12-03', important: true })];
  L.rollover(plans, '2026-12-04', '2026-12-03');
  const today = L.plansOn(plans, '2026-12-04');
  eq(today[0].important, true);
});

t('结转：前一天没有未完成时不新增', () => {
  const plans = [mk({ text: 'A', date: '2026-12-03', done: true })];
  eq(L.rollover(plans, '2026-12-04', '2026-12-03'), 0);
  eq(L.plansOn(plans, '2026-12-04').length, 0);
});

t('结转：更早日期的陈账不会被带（只认昨天）', () => {
  const plans = [mk({ text: '老账', date: '2026-11-20' })];
  eq(L.rollover(plans, '2026-12-04', '2026-12-03'), 0);
});

t('结转：连续三天，每天各带一次', () => {
  const plans = [mk({ text: '拖了三天', date: '2026-12-02', id: 'root' })];
  L.rollover(plans, '2026-12-03', '2026-12-02');   // → 12-03 有 1 条
  L.rollover(plans, '2026-12-04', '2026-12-03');   // → 12-04 有 1 条
  eq(L.plansOn(plans, '2026-12-02').length, 1);
  eq(L.plansOn(plans, '2026-12-03').length, 1);
  eq(L.plansOn(plans, '2026-12-04').length, 1);
  // 12-04 那条的来源应是 12-03
  eq(L.plansOn(plans, '2026-12-04')[0].carriedFrom, '2026-12-03');
});

/* ---------- 汇总 ---------- */
console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
