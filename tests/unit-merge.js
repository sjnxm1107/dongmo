/* 冬墨 · 数据包合并测试（Node）
 * 跑法：node tests/unit-merge.js
 * 只测「只补没有的」这条逻辑：不覆盖本地、按 id 判重、周计划只补空的那几天。
 */
'use strict';

const path = require('path');

// 最小 localStorage 垫片，让 store 在 Node 里能跑
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  key: (i) => Array.from(mem.keys())[i] || null,
  get length() { return mem.size; }
};

globalThis.window = globalThis;
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'store.js'));

const DM = globalThis.DM;
const U = DM.util;
const S = DM.store;

let pass = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fails.push({ name, msg: (e && e.message) || String(e) }); }
}
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || 'eq') + ' 期望 ' + y + '，实际 ' + x);
}

function fresh() {
  mem.clear();
  S.reset();
  S.init();
}

function plan(id, text) {
  return { id, date: U.todayStr(), text, time: null, target: null, dueNote: '',
    important: false, done: false, doneAt: null, createdAt: U.nowIso(), rolled: false, carriedFrom: null };
}

t('本地没有的会被补进来', () => {
  fresh();
  const r = S.mergeData({ plans: [plan('p1', '对面的计划')] });
  eq(r.plans, 1);
  eq(S.get('plans').length, 1);
  eq(S.get('plans')[0].text, '对面的计划');
});

t('本地已有的同 id 不动（不被覆盖）', () => {
  fresh();
  S.get('plans').push(plan('p1', '我这边的版本'));
  S.save('plans');

  const r = S.mergeData({ plans: [plan('p1', '对面的版本'), plan('p2', '只对面有')] });
  eq(r.plans, 1, '只补一条');
  const texts = S.get('plans').map((p) => p.text).sort();
  eq(texts, ['只对面有', '我这边的版本']);
});

t('课程、拾念、考试、体重都按 id 补', () => {
  fresh();
  const r = S.mergeData({
    courses: [{ id: 'c1', name: '新课', teacher: '', location: '', day: 1, startSlot: 1, endSlot: 2, weeks: [], note: '' }],
    ideas: [{ id: 'i1', text: '一个念头', done: false, createdAt: U.nowIso() }],
    exams: [{ id: 'e1', course: '考试', date: '2026-12-20', start: '09:00', end: '11:00', location: '', note: '' }],
    body: [{ id: 'b1', date: '2026-12-06', weight: 48.2 }]
  });
  eq([r.courses, r.ideas, r.exams, r.body], [1, 1, 1, 1]);
  eq(S.get('courses').length, 1);
  eq(S.get('body')[0].weight, 48.2);
});

t('打卡记录按 id 补，周计划只补空的那天', () => {
  fresh();
  S.get('fitness').weekPlan[1] = { label: '我这天有计划', rest: false, exercises: [{ name: '卧推', sets: 3, reps: '8' }] };
  S.save('fitness');

  const r = S.mergeData({
    fitness: {
      weekPlan: {
        1: { label: '对面的周一', rest: false, exercises: [{ name: '不该进来', sets: 3, reps: '8' }] },
        3: { label: '对面的周三', rest: false, exercises: [{ name: '深蹲', sets: 4, reps: '8' }] }
      },
      logs: [{ id: 'l1', date: '2026-12-05', weekday: 6, label: '腿', exercises: [], minutes: 40, note: '', completedAt: U.nowIso() }]
    }
  });
  eq(r.logs, 1);
  eq(r.weekPlan, 1, '只补周三');
  eq(S.get('fitness').weekPlan[1].label, '我这天有计划');
  eq(S.get('fitness').weekPlan[3].label, '对面的周三');
});

t('一模一样的两份互导，什么都不补', () => {
  fresh();
  S.get('plans').push(plan('p1', 'A'));
  S.save('plans');
  const r = S.mergeData({ plans: [plan('p1', 'A')] });
  eq(r.plans, 0);
  eq(S.get('plans').length, 1);
});

t('空包 / 坏数据不炸', () => {
  fresh();
  eq(S.mergeData(null).plans, 0);
  eq(S.mergeData({}).plans, 0);
  eq(S.mergeData({ plans: 'nope' }).plans, 0);
  eq(S.get('plans').length, 0);
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
