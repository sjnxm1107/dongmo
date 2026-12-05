/* 冬墨 · 诗句测试（Node）
 * 跑法：node tests/unit-quotes.js
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'logic.js'));
require(path.join(JS, 'quotes.js'));

const L = globalThis.DM.logic;
const LIST = globalThis.DM.quotes.list;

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

t('诗句库至少有 50 条', () => {
  ok(Array.isArray(LIST), '是数组');
  ok(LIST.length >= 50, '实际 ' + LIST.length + ' 条');
});

t('每条都有诗句、作者、出处，且都不为空', () => {
  LIST.forEach((q, i) => {
    ok(q.t && q.t.trim(), '第 ' + i + ' 条缺诗句');
    ok(q.a && q.a.trim(), '第 ' + i + ' 条缺作者');
    ok(q.s && q.s.trim(), '第 ' + i + ' 条缺出处');
  });
});

t('没有重复的诗句', () => {
  const seen = new Set();
  LIST.forEach(q => {
    ok(!seen.has(q.t), '重复：' + q.t);
    seen.add(q.t);
  });
});

t('每 3 天轮到一条外文，相邻两天不重复', () => {
  let prev = null;
  let hasForeign = false;
  for (let i = 0; i < 12; i++) {
    const q = L.quoteOfDay(new Date(2026, 0, 1 + i), 0);
    ok(q && q.t, '第 ' + (i + 1) + ' 天取不到');
    if (prev !== null) ok(q.t !== prev, '第 ' + (i + 1) + ' 天和前一天重复');
    prev = q.t;
    if (q.tr) hasForeign = true;
  }
  ok(hasForeign, '12 天里应该出现外文');
});

t('同一天取两次结果一样', () => {
  const a = L.quoteOfDay(new Date(2026, 11, 5), 0);
  const b = L.quoteOfDay(new Date(2026, 11, 5), 0);
  eq(a.t, b.t);
});

t('offset 换一句', () => {
  const a = L.quoteOfDay(new Date(2026, 11, 5), 0);
  const b = L.quoteOfDay(new Date(2026, 11, 5), 1);
  ok(a.t !== b.t, '换一句应该不同');
});

t('offset 很大或为负都不会越界', () => {
  const a = L.quoteOfDay(new Date(2026, 11, 5), 5000);
  ok(a && a.t, 'offset 5000 应该取到');
  const b = L.quoteOfDay(new Date(2026, 11, 5), -5000);
  ok(b && b.t, 'offset -5000 应该取到');
});

t('offset 为负数不会越界', () => {
  const a = L.quoteOfDay(new Date(2026, 11, 5), -1);
  ok(a && a.t, '不该是空');
});

t('相邻两天取到的不是同一句', () => {
  const a = L.quoteOfDay(new Date(2026, 11, 5), 0);
  const b = L.quoteOfDay(new Date(2026, 11, 6), 0);
  ok(a.t !== b.t, '两天应该换句');
});

t('跨年：12 月 31 日与次年 1 月 1 日连续', () => {
  const last = L.quoteOfDay(new Date(2026, 11, 31), 0);
  const first = L.quoteOfDay(new Date(2027, 0, 1), 0);
  ok(last && first);
  const iLast = LIST.findIndex(q => q.t === last.t);
  const iFirst = LIST.findIndex(q => q.t === first.t);
  eq(iFirst, (iLast + 1) % LIST.length, '次年第一天应是下一条');
});

t('没有诗句库时返回 null', () => {
  const saved = globalThis.DM.quotes;
  globalThis.DM.quotes = { list: [] };
  eq(L.quoteOfDay(new Date(), 0), null);
  globalThis.DM.quotes = saved;
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
