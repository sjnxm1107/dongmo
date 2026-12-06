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
/* ---------- 长期 / 未来 / 进度 ---------- */

t('longPlans：只返回没有日期的', () => {
  const list = [
    mk({ text: '今天', date: '2026-12-05' }),
    mk({ text: '长期', date: null }),
    mk({ text: '未来', date: '2026-12-20' })
  ];
  eq(L.longPlans(list).map(x => x.text), ['长期']);
});

t('longPlans：没有长期计划时返回空数组', () => {
  eq(L.longPlans([mk({})]), []);
  eq(L.longPlans(null), []);
});

t('futurePlans：只返回今天之后的，并按日期升序', () => {
  const list = [
    mk({ text: '下周', date: '2026-12-12' }),
    mk({ text: '今天', date: '2026-12-05' }),
    mk({ text: '明天', date: '2026-12-06' }),
    mk({ text: '长期', date: null })
  ];
  eq(L.futurePlans(list, '2026-12-05').map(x => x.text), ['明天', '下周']);
});

t('futurePlans：没有未来的返回空', () => {
  eq(L.futurePlans([mk({ text: '今天', date: '2026-12-05' })], '2026-12-05'), []);
});

t('planDone：普通计划看 done', () => {
  ok(L.planDone(mk({ done: true })));
  ok(!L.planDone(mk({ done: false })));
});

t('planDone：带进度的看到没到总数', () => {
  ok(!L.planDone(mk({ done: false, target: { cur: 3, total: 10 } })));
  ok(L.planDone(mk({ done: true, target: { cur: 10, total: 10 } })));
});

t('planBump：点一下 +1，没到顶返回 false', () => {
  const p = mk({ target: { cur: 3, total: 10 } });
  eq(L.planBump(p), false);
  eq(p.target.cur, 4);
});

t('planBump：到总数返回 true，不会再加', () => {
  const p = mk({ target: { cur: 9, total: 10 } });
  eq(L.planBump(p), true);
  eq(p.target.cur, 10);
  eq(L.planBump(p), true);
  eq(p.target.cur, 10);
});

t('planBump：没有目标时不动', () => {
  const p = mk({});
  eq(L.planBump(p), false);
});

t('结转：长期计划不参与跨天结转', () => {
  const list = [
    mk({ text: '长期', date: null, done: false }),
    mk({ text: '昨天没做', date: '2026-12-04', done: false })
  ];
  const n = L.rollover(list, '2026-12-05', '2026-12-04');
  eq(n, 1);
  eq(list.filter(x => x.date === '2026-12-05').map(x => x.text), ['昨天没做']);
});

t('结转：带进度的计划把进度一起带过去', () => {
  const list = [mk({ text: '读书', date: '2026-12-04', done: false, target: { cur: 3, total: 10 } })];
  L.rollover(list, '2026-12-05', '2026-12-04');
  const moved = list.find(x => x.date === '2026-12-05');
  eq(moved.target, { cur: 3, total: 10 });
});

t('planUnbump：减一，减到 0 返回 true', () => {
  const p = mk({ target: { cur: 1, total: 10 } });
  eq(L.planUnbump(p), true);
  eq(p.target.cur, 0);
});

t('planUnbump：已经是 0 时不再减', () => {
  const p = mk({ target: { cur: 0, total: 10 } });
  L.planUnbump(p);
  eq(p.target.cur, 0);
  eq(L.planUnbump(p), true);
});

t('planUnbump：减完再加回来', () => {
  const p = mk({ target: { cur: 5, total: 10 } });
  L.planUnbump(p);
  eq(p.target.cur, 4);
  L.planBump(p);
  eq(p.target.cur, 5);
});

t('planProgress：带 target 且已满的算已完成', () => {
  const list = [
    { done: false, target: { cur: 10, total: 10 } },
    { done: true },
    { done: false }
  ];
  eq(L.planProgress(list).done, 2);
  eq(L.planProgress(list).percent, 67);
});

/* ---------- 已完成：最近几条露、其余收起 ---------- */

t('recentDone：默认只露最近 5 条', () => {
  const list = [];
  for (let i = 0; i < 8; i++) {
    list.push(mk({ text: 'D' + i, done: true, doneAt: '2026-12-0' + (i + 1) + 'T09:00:00Z' }));
  }
  const r = L.recentDone(list);
  eq(r.total, 8);
  eq(r.shown.length, 5);
  eq(r.hidden.length, 3);
  eq(r.shown[0].text, 'D7', '最近的排最前');
  eq(r.shown[4].text, 'D3');
  eq(r.hidden[0].text, 'D2');
});

t('recentDone：跨天也算，不看是哪天完成的', () => {
  const list = [
    mk({ text: '今天', date: '2026-12-06', done: true, doneAt: '2026-12-06T09:00:00Z' }),
    mk({ text: '上周', date: '2026-11-29', done: true, doneAt: '2026-11-29T09:00:00Z' })
  ];
  eq(L.recentDone(list, 5).shown.map(x => x.text), ['今天', '上周']);
});

t('recentDone：没做完的不算进去', () => {
  const list = [
    mk({ text: 'Done', done: true, doneAt: '2026-12-04T09:00:00Z' }),
    mk({ text: 'Open' })
  ];
  const r = L.recentDone(list);
  eq(r.total, 1);
  eq(r.shown.map(x => x.text), ['Done']);
});

t('recentDone：不限条数时全都露出来', () => {
  const list = [];
  for (let i = 0; i < 7; i++) list.push(mk({ done: true, doneAt: '2026-12-04T0' + i + ':00:00Z' }));
  eq(L.recentDone(list, 9999).shown.length, 7);
  eq(L.recentDone(list, 9999).hidden.length, 0);
});

t('recentDone：没有完成时间的老数据排在最后', () => {
  const list = [
    mk({ text: '没时间', done: true, doneAt: null, createdAt: '2026-12-09T00:00:00Z' }),
    mk({ text: '有时间', done: true, doneAt: '2026-12-01T00:00:00Z' })
  ];
  eq(L.recentDone(list).shown.map(x => x.text), ['有时间', '没时间']);
  eq(L.recentDone(list, 1).shown.map(x => x.text), ['有时间'], '露 1 条时不露老数据');
});

t('recentDone：进度满的也算完成', () => {
  const list = [
    mk({ text: '攒够', target: { cur: 10, total: 10 } }),
    mk({ text: '没够', target: { cur: 9, total: 10 } })
  ];
  eq(L.recentDone(list).shown.map(x => x.text), ['攒够']);
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
