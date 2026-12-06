/* 冬墨 · 更新检查逻辑测试（Node）
 * 跑法：node tests/unit-update.js
 * 只测纯逻辑（版本号比较、状态文案），网络与界面在浏览器里验。
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'update.js'));

const Up = globalThis.DM.update;
const cmp = Up.compareVersion;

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

t('同版本相等', () => eq(cmp('1.13.0', '1.13.0'), 0));
t('修订号大的更新', () => eq(cmp('1.13.1', '1.13.0'), 1));
t('功能号大的更新', () => eq(cmp('1.14.0', '1.13.9'), 1));
t('阶段号大的更新', () => eq(cmp('2.0.0', '1.99.99'), 1));
t('旧版本返回 -1', () => eq(cmp('1.12.0', '1.13.0'), -1));
t('段数不同按 0 补齐', () => {
  eq(cmp('1.13', '1.13.0'), 0);
  eq(cmp('1.13.0.1', '1.13.0'), 1);
});
t('空值当 0.0.0', () => {
  eq(cmp(null, '0.0.0'), 0);
  eq(cmp('1.0.0', null), 1);
  eq(cmp(undefined, undefined), 0);
});
t('非数字段不会炸', () => {
  ok(isFinite(cmp('1.x.0', '1.0.0')), '应返回数字');
  eq(cmp('1.x.0', '1.0.0'), 0);
});
t('十位数按数字比，不按字符串比', () => {
  eq(cmp('1.10.0', '1.9.0'), 1, '10 应该比 9 新');
  eq(cmp('1.9.0', '1.10.0'), -1);
});

t('还没检查时状态是「还没检查过」', () => {
  eq(Up.statusText(), '还没检查过');
});
t('状态函数能拿到当前版本', () => {
  globalThis.DM.VERSION_TEXT = '1.13.0';
  eq(Up.current(), '1.13.0');
  eq(Up.compareVersion('1.13.0', Up.current()), 0);
  delete globalThis.DM.VERSION_TEXT;
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
