/* 冬墨 · 考试测试（Node）
 * 跑法：node tests/unit-exams.js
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
    clear() { m.clear(); }
  };
})();
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'store.js'));
require(path.join(JS, 'logic.js'));

const S = globalThis.DM.store;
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

const NOW = new Date(2026, 11, 5, 9, 0);   // 2026-12-05 09:00

function mk(date, start, end) {
  return { id: 'e1', course: '马克思主义基本原理', date: date, start: start || '08:00', end: end || '10:00', location: '3号楼-615', note: '' };
}

/* ---------- 规范化 ---------- */

t('normalizeExam：缺科目返回 null', () => {
  eq(S.normalizeExam({ date: '2026-12-20' }), null);
});

t('normalizeExam：日期格式不对返回 null', () => {
  eq(S.normalizeExam({ course: '马原', date: '2026/12/20' }), null);
});

t('normalizeExam：缺时间时给默认值', () => {
  const e = S.normalizeExam({ course: '马原', date: '2026-12-20' });
  eq(e.start, '08:00');
  eq(e.end, '10:00');
  ok(e.id, '应有 id');
});

t('normalizeExams：按日期 + 时间升序', () => {
  const list = S.normalizeExams([
    { course: 'B', date: '2026-12-20', start: '14:00' },
    { course: 'A', date: '2026-12-20', start: '08:00' },
    { course: 'C', date: '2026-12-10', start: '10:00' }
  ]);
  eq(list.map(x => x.course), ['C', 'A', 'B']);
});

/* ---------- 倒计时 ---------- */

t('倒计时：15 天后', () => {
  const cd = L.examCountdown(mk('2026-12-20'), NOW);
  eq(cd.days, 15);
  eq(cd.state, 'far');
  eq(cd.text, '还有 15 天');
});

t('倒计时：明天', () => {
  const cd = L.examCountdown(mk('2026-12-06'), NOW);
  eq(cd.days, 1);
  eq(cd.state, 'soon');
  eq(cd.text, '明天');
});

t('倒计时：今天还没开始，显示还有几小时', () => {
  const cd = L.examCountdown(mk('2026-12-05', '12:00', '14:00'), NOW);
  eq(cd.state, 'today');
  eq(cd.text, '今天 · 3 小时后');
});

t('倒计时：正在考', () => {
  const cd = L.examCountdown(mk('2026-12-05', '08:00', '10:00'), NOW);
  eq(cd.state, 'today');
  eq(cd.text, '今天 · 正在考');
});

t('倒计时：已经考完', () => {
  const cd = L.examCountdown(mk('2026-12-04'), NOW);
  eq(cd.state, 'past');
  eq(cd.text, '已结束');
});

t('倒计时：今天上午考完，下午就显示已结束', () => {
  const cd = L.examCountdown(mk('2026-12-05', '08:00', '10:00'), new Date(2026, 11, 5, 11, 0));
  eq(cd.state, 'past');
});

/* ---------- 未考列表 ---------- */

t('examsUpcoming：过滤掉考完的，按时间升序', () => {
  const list = S.normalizeExams([
    { course: '考完的', date: '2026-12-01' },
    { course: '后面的', date: '2026-12-20' },
    { course: '明天的', date: '2026-12-06' }
  ]);
  const up = L.examsUpcoming(list, NOW);
  eq(up.map(x => x.course), ['明天的', '后面的']);
});

t('examsUpcoming：一场都没有时返回空数组', () => {
  eq(L.examsUpcoming([], NOW), []);
  eq(L.examsUpcoming(null, NOW), []);
});

/* ---------- 某天的考试 ---------- */

t('examsOn：按日期筛', () => {
  const list = S.normalizeExams([
    { course: 'A', date: '2026-12-20' },
    { course: 'B', date: '2026-12-20', start: '14:00' },
    { course: 'C', date: '2026-12-21' }
  ]);
  eq(L.examsOn(list, '2026-12-20').length, 2);
  eq(L.examsOn(list, '2026-12-21').length, 1);
  eq(L.examsOn(list, '2026-12-22').length, 0);
});

/* ---------- 存储 ---------- */

t('save 后 init 能读回考试', () => {
  globalThis.localStorage.clear();
  delete globalThis.DM_SEED;
  S.reset();
  S.init();

  S.get('exams').push({ id: 'x1', course: '大学英语A', date: '2026-12-20', start: '08:00', end: '10:00', location: '3号楼-209', note: '' });
  S.save('exams');

  S.reset();
  const st = S.init();
  eq(st.exams.length, 1);
  eq(st.exams[0].course, '大学英语A');
});

t('导出对象带 exams，导入校验认它', () => {
  const o = S.exportObject();
  eq(o.data.exams.length, 1);
  eq(S.importPreview(o).exams, 1);
  eq(S.validateImport(o), null);
});

t('导入：exams 不是数组要被拦', () => {
  const bad = {
    app: '冬墨',
    data: { settings: {}, courses: [], plans: [], fitness: {}, body: [], exams: 'x' }
  };
  eq(S.validateImport(bad), '考试数据格式不对');
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
