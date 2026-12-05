/* 冬墨 · 拾念测试（Node）
 * 跑法：node tests/unit-ideas.js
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

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'store.js'));

const U = globalThis.DM.util;
const S = globalThis.DM.store;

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

function freshStore() {
  globalThis.localStorage.clear();
  delete globalThis.DM_SEED;
  S.reset();
  return S.init();
}

/* ---------- 规范化 ---------- */

t('normalizeIdea：空文本返回 null', () => {
  eq(S.normalizeIdea({ text: '' }), null);
  eq(S.normalizeIdea({ text: '   ' }), null);
  eq(S.normalizeIdea(null), null);
});

t('normalizeIdea：补 id 和创建时间', () => {
  const it = S.normalizeIdea({ text: '想到一个点子' });
  ok(it.id, '有 id');
  ok(it.createdAt, '有创建时间');
  eq(it.text, '想到一个点子');
});

t('normalizeIdea：超长文本截到 500 字', () => {
  const long = '啊'.repeat(800);
  const it = S.normalizeIdea({ text: long });
  eq(it.text.length, 500);
});

t('normalizeIdeas：按时间倒序，最新的在前', () => {
  const list = S.normalizeIdeas([
    { text: '早', createdAt: '2026-12-05T01:00:00.000Z' },
    { text: '晚', createdAt: '2026-12-05T09:00:00.000Z' },
    { text: '中', createdAt: '2026-12-05T05:00:00.000Z' }
  ]);
  eq(list.map(x => x.text), ['晚', '中', '早']);
});

t('normalizeIdeas：非数组返回空数组', () => {
  eq(S.normalizeIdeas(null), []);
  eq(S.normalizeIdeas({}), []);
});

/* ---------- 存储 ---------- */

t('init：没有数据时 ideas 是空数组', () => {
  const st = freshStore();
  ok(Array.isArray(st.ideas));
  eq(st.ideas.length, 0);
});

t('save 后能用 init 读回', () => {
  const st = freshStore();
  st.ideas.unshift({ id: 'i1', text: '记一条', createdAt: '2026-12-05T03:00:00.000Z' });
  S.save('ideas');

  S.reset();
  const st2 = S.init();
  eq(st2.ideas.length, 1);
  eq(st2.ideas[0].text, '记一条');
});

t('删除后保存，刷新不再出现', () => {
  const st = freshStore();
  st.ideas.unshift({ id: 'i1', text: '要删的', createdAt: '2026-12-05T03:00:00.000Z' });
  S.save('ideas');
  st.ideas.length = 0;
  S.save('ideas');

  S.reset();
  eq(S.init().ideas.length, 0);
});

/* ---------- 快照 / 导出 / 导入 ---------- */

t('快照里带上 ideas', () => {
  const st = freshStore();
  st.ideas.unshift({ id: 'i1', text: '快照里要有我', createdAt: '2026-12-05T03:00:00.000Z' });
  S.save('ideas');
  S.takeSnapshotIfNeeded('2026-12-05');

  const list = S.snapshotList();
  eq(list[0].counts.ideas, 1);
});

t('导出对象里带上 ideas', () => {
  freshStore();
  S.get('ideas').unshift({ id: 'i1', text: '导出我', createdAt: '2026-12-05T03:00:00.000Z' });
  S.save('ideas');

  const o = S.exportObject();
  eq(o.data.ideas.length, 1);
  eq(S.importPreview(o).ideas, 1);
});

t('导入：带 ideas 的备份能通过校验', () => {
  const obj = {
    app: '冬墨', version: 2,
    data: { settings: {}, courses: [], plans: [], fitness: {}, body: [], ideas: [] }
  };
  eq(S.validateImport(obj), null);
});

t('导入：旧备份没有 ideas 段也能通过', () => {
  const obj = {
    app: '冬墨', version: 1,
    data: { settings: {}, courses: [], plans: [], fitness: {}, body: [] }
  };
  eq(S.validateImport(obj), null);
});

t('导入：ideas 不是数组要被拦', () => {
  const obj = {
    app: '冬墨',
    data: { settings: {}, courses: [], plans: [], fitness: {}, body: [], ideas: 'x' }
  };
  eq(S.validateImport(obj), '拾念数据格式不对');
});

t('applyAll：导入后 ideas 被替换并落盘', () => {
  freshStore();
  S.applyAll({
    settings: {}, courses: [], plans: [], fitness: { weekPlan: {}, logs: [] }, body: [],
    ideas: [{ id: 'x1', text: '导入进来的', createdAt: '2026-12-05T04:00:00.000Z' }]
  });
  eq(S.get('ideas').length, 1);
  ok(globalThis.localStorage.getItem('dongmo:ideas'), '已写入 localStorage');
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
