/* 冬墨 · 删除记录（墓碑）与课程去重测试（Node）
 * 跑法：node tests/unit-delete.js
 *
 * 这两条是同步里最容易出错的：
 *   - 删掉的课被另一台的整份数据加回来（没有删除记录）
 *   - 同一门课两端 id 不同，合并后变成两条
 */
'use strict';

const path = require('path');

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
function ok(v, label) { if (!v) throw new Error(label || '期望为真'); }

function fresh() {
  mem.clear();
  S.reset();
  S.init();
}

function course(id, name, extra) {
  return Object.assign({
    id, name, teacher: '董柯', location: '3号楼-615',
    day: 1, startSlot: 1, endSlot: 2, weeks: [1, 2, 3], note: '课号039'
  }, extra || {});
}

t('删课程：列表没了，删除记录留下', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');

  const removed = S.removeById('courses', 'c1');
  eq(removed.name, '马克思主义基本原理');
  eq(S.get('courses').length, 0);
  ok(S.isTombstoned('courses', 'c1'), '应留下删除记录');
});

t('删掉的课不会被「先拉后合」加回来', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');
  S.removeById('courses', 'c1');

  // 云端还留着这一条
  const r = S.mergeData({ courses: [course('c1', '马克思主义基本原理')] });
  eq(r.courses, 0, '不该再补进来');
  eq(S.get('courses').length, 0);
});

t('对面的删除记录，这边也跟着删', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'), course('c2', '电子政务'));
  S.save('courses');

  const r = S.mergeData({ deleted: { courses: { c1: U.nowIso() } } });
  eq(r.removed, 1);
  eq(S.get('courses').map((c) => c.id), ['c2']);
});

t('同一门课两端 id 不同，合并后还是一条', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');

  // 另一台导入过课表，同一门课是 c9
  const r = S.mergeData({ courses: [course('c9', '马克思主义基本原理')] });
  eq(r.courses, 0, '业务指纹相同，不该补');
  eq(S.get('courses').length, 1);
  eq(S.get('courses')[0].id, 'c1');
});

t('真不一样的两门课照常补进来', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');

  const r = S.mergeData({ courses: [course('c9', '马克思主义基本原理', { location: '1号楼-4L' })] });
  eq(r.courses, 1);
  eq(S.get('courses').length, 2);
});

t('同一门课周次写得不完全一样，也算重复', () => {
  fresh();
  S.get('courses').push(course('c1', '大学体育B', { weeks: [4, 5, 6, 7, 8] }));
  S.save('courses');

  const r = S.mergeData({ courses: [course('c9', '大学体育B', { weeks: [5, 6, 7] })] });
  eq(r.courses, 0, '周次有交集，不该补成第二条');
  eq(S.get('courses').length, 1);
});

t('同一门课周次完全不重叠，是两段安排，都留着', () => {
  fresh();
  S.get('courses').push(course('c1', '大学体育B', { weeks: [1, 2, 3] }));
  S.save('courses');

  const r = S.mergeData({ courses: [course('c9', '大学体育B', { weeks: [10, 11, 12] })] });
  eq(r.courses, 1, '周次没交集，应该补进来');
  eq(S.get('courses').length, 2);
});

t('清理重复时把周次并起来', () => {
  fresh();
  S.get('courses').push(
    course('c1', '大学体育B', { weeks: [4, 5, 6] }),
    course('c2', '大学体育B', { weeks: [6, 7, 8] })
  );
  S.save('courses');

  S.reset();
  S.init();
  eq(S.get('courses').length, 1);
  eq(S.get('courses')[0].weeks, [4, 5, 6, 7, 8]);
});

t('本地历史重复，init 时会清掉', () => {
  fresh();
  S.get('courses').push(
    course('c1', '马克思主义基本原理'),
    course('c2', '马克思主义基本原理')
  );
  S.save('courses');

  // 重新载入一次（模拟下次打开）
  S.reset();
  S.init();
  eq(S.get('courses').length, 1, '同指纹只留一条');
  eq(S.takeDedupeNotice(), 1, '要留下「清理了几条」的提示');
  eq(S.takeDedupeNotice(), 0, '提示只给一次');
});

t('撤销删除：数据回来，删除记录清掉', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');

  const removed = S.removeById('courses', 'c1');
  ok(S.isTombstoned('courses', 'c1'));
  S.restoreById('courses', removed, 0);
  eq(S.get('courses').length, 1);
  ok(!S.isTombstoned('courses', 'c1'), '删除记录应清掉');
});

t('打卡记录删除也走同一套', () => {
  fresh();
  S.get('fitness').logs.push({
    id: 'l1', date: '2026-12-06', weekday: 6, label: '推',
    exercises: [], minutes: 40, note: '', completedAt: U.nowIso()
  });
  S.save('fitness');

  const removed = S.removeById('logs', 'l1');
  eq(removed.id, 'l1');
  eq(S.get('fitness').logs.length, 0);
  ok(S.isTombstoned('logs', 'l1'));

  const r = S.mergeData({ fitness: { logs: [{
    id: 'l1', date: '2026-12-06', weekday: 6, label: '推',
    exercises: [], minutes: 40, note: '', completedAt: U.nowIso()
  }] } });
  eq(r.logs, 0, '删掉的打卡不该被合并回来');
  eq(S.get('fitness').logs.length, 0);
});

t('整份替换会重置删除记录', () => {
  fresh();
  S.get('courses').push(course('c1', '马克思主义基本原理'));
  S.save('courses');
  S.removeById('courses', 'c1');
  ok(S.isTombstoned('courses', 'c1'));

  S.applyAll({
    settings: S.get('settings'),
    courses: [course('c1', '马克思主义基本原理')],
    plans: [], fitness: { weekPlan: {}, logs: [] }, body: [], ideas: [], exams: []
  });
  eq(S.get('courses').length, 1);
  ok(!S.isTombstoned('courses', 'c1'), '旧删除记录不能挡住新导入的数据');
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
