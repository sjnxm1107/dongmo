/* 冬墨 · 同步模块测试（Node）
 * 跑法：node tests/unit-sync.js
 * 不碰网络：fetch / localStorage 都是替身。
 * 局域网同步已经去掉，这里只验云端这一条路。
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
globalThis.location = { protocol: 'file:', origin: 'null', href: 'file:///x/index.html' };
globalThis.document = { addEventListener() {}, hidden: false };

const calls = [];
globalThis.fetch = function (url, opt) {
  calls.push({
    url,
    method: (opt && opt.method) || 'GET',
    headers: (opt && opt.headers) || {},
    body: opt && opt.body
  });
  return Promise.resolve({
    status: 200,
    text: () => Promise.resolve(JSON.stringify({
      ok: true, savedAt: '2026-12-06T07:00:00.000Z', version: '1.18.0', data: {}
    }))
  });
};

delete globalThis.DM;
const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'store.js'));
require(path.join(JS, 'sync.js'));

const DM = globalThis.DM;
const S = DM.store;
const SY = DM.sync;
const CLOUD = 'https://1554228611-ecunhbfhx3.ap-guangzhou.tencentscf.com/';

DM.ui = { toast() {}, confirm: () => Promise.resolve(false) };

const cases = [];
function t(name, fn) { cases.push({ name, fn }); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || 'eq') + ' 期望 ' + y + '，实际 ' + x);
}
function reset() {
  mem.clear();
  S.reset();
  S.init();
  calls.length = 0;
}

t('只有云同步一条路，地址是腾讯云函数', () => {
  reset();
  eq(SY.mode(), 'cloud');
  eq(SY.endpoint(), CLOUD);
});

t('口令至少 12 位才启用；关掉后不启用', () => {
  reset();
  SY.configure({ token: 'short', on: true });
  eq(SY.ready(), false);
  SY.configure({ token: '0123456789abc', on: true });
  eq(SY.ready(), true);
  SY.configure({ on: false });
  eq(SY.ready(), false);
});

t('推送是「先 GET 合并、再 PUT」，带鉴权头', async () => {
  reset();
  SY.configure({ token: '0123456789abc', on: true });
  const ok1 = await SY.push(true);
  eq(ok1, true);
  eq(calls.length, 2, '先拉后推，两次请求');
  eq(calls[0].method, 'GET', '第一次是 GET（把云端有的合进来）');
  eq(calls[1].method, 'PUT');
  eq(calls[1].url, CLOUD);
  eq(calls[1].headers.Authorization, 'Bearer 0123456789abc');
  const sent = JSON.parse(calls[1].body);
  if (!sent.data || !Array.isArray(sent.data.plans)) throw new Error('推送内容里没有 data.plans');
});

t('没开同步时推送直接返回 false，不发请求', async () => {
  reset();
  SY.configure({ on: false });
  const ok = await SY.push(true);
  eq(ok, false);
  eq(calls.length, 0);
});

t('拉取只发一次 GET', async () => {
  reset();
  SY.configure({ token: '0123456789abc', on: true });
  await SY.pull(true);
  eq(calls.length, 1);
  eq(calls[0].method, 'GET');
  eq(calls[0].url, CLOUD);
});

t('「立即同步」是先拉后推，一步到位', async () => {
  reset();
  SY.configure({ token: '0123456789abc', on: true });
  await SY.syncNow(true);
  const methods = calls.map((c) => c.method);
  eq(methods, ['GET', 'GET', 'PUT'], '拉一次，推之前再合一次');
  eq(calls[calls.length - 1].headers.Authorization, 'Bearer 0123456789abc');
});

t('默认就是开着的：配好口令直接能用', () => {
  reset();
  // 用户只填口令，不点任何开关
  SY.configure({ token: '0123456789abc' });
  eq(SY.ready(), true);
});

(async () => {
  let pass = 0;
  const fails = [];
  for (const c of cases) {
    try { await c.fn(); pass++; } catch (e) { fails.push({ name: c.name, msg: (e && e.message) || String(e) }); }
  }
  console.log('');
  for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
  console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
  process.exit(fails.length ? 1 : 0);
})();
