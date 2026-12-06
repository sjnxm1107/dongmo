/* 冬墨 · 同步模块测试（Node）
 * 跑法：node tests/unit-sync.js
 * 不碰网络：fetch / localStorage 都是替身。
 * 主要验「两种同步方式的地址和请求头对不对」——浏览器里点按钮走的就是这段。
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
    text: () => Promise.resolve(JSON.stringify({ ok: true, savedAt: '2026-12-06T07:00:00.000Z', version: '1.16.0', data: {} }))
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
const CLOUD = 'https://dongmo-app.netlify.app/.netlify/functions/sync';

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
  globalThis.location = { protocol: 'file:', origin: 'null' };
}

t('默认是云同步，地址是线上函数', () => {
  reset();
  eq(SY.mode(), 'cloud');
  eq(SY.endpoint(), CLOUD);
});

t('切到局域网后，file:// 打开默认找 localhost:8899', () => {
  reset();
  SY.configure({ mode: 'lan', on: true, lanUrl: '' });
  eq(SY.mode(), 'lan');
  eq(SY.endpoint(), 'http://localhost:8899/api/data');
});

t('局域网地址可以手填，末尾斜杠会被吃掉', () => {
  reset();
  SY.configure({ mode: 'lan', on: true, lanUrl: 'http://192.168.0.107:8899/' });
  eq(SY.endpoint(), 'http://192.168.0.107:8899/api/data');
});

t('页面是 http 时直接用同源地址', () => {
  reset();
  globalThis.location = { protocol: 'http:', origin: 'http://192.168.0.107:8899' };
  SY.configure({ mode: 'lan', on: true, lanUrl: '' });
  eq(SY.endpoint(), 'http://192.168.0.107:8899/api/data');
});

t('局域网模式不需要口令；云模式要 12 位', () => {
  reset();
  SY.configure({ mode: 'lan', on: true, lanUrl: '' });
  eq(SY.ready(), true);
  SY.configure({ mode: 'cloud', on: true, token: 'short' });
  eq(SY.ready(), false);
  SY.configure({ mode: 'cloud', on: true, token: '0123456789abc' });
  eq(SY.ready(), true);
  SY.configure({ on: false });
  eq(SY.ready(), false);
});

t('推送是「先 GET 合并、再 PUT」，局域网不带鉴权头', async () => {
  reset();
  SY.configure({ mode: 'lan', on: true, lanUrl: 'http://192.168.0.107:8899' });
  const ok1 = await SY.push(true);
  eq(ok1, true);
  eq(calls.length, 2, '先拉后推，两次请求');
  eq(calls[0].method, 'GET', '第一次是 GET（把云端有的合进来）');
  eq(calls[1].method, 'PUT');
  eq(calls[1].url, 'http://192.168.0.107:8899/api/data');
  eq(calls[1].headers.Authorization, undefined, '局域网不该带鉴权头');

  calls.length = 0;
  SY.configure({ mode: 'cloud', on: true, token: '0123456789abc' });
  await SY.push(true);
  eq(calls[0].url, CLOUD);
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

t('拉取也是 PUT/GET 成对，局域网拉的是 /api/data', async () => {
  reset();
  SY.configure({ mode: 'lan', on: true, lanUrl: 'http://192.168.0.107:8899' });
  await SY.pull(true);
  eq(calls.length, 1);
  eq(calls[0].method, 'GET');
  eq(calls[0].url, 'http://192.168.0.107:8899/api/data');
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
