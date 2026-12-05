/* 冬墨 · 农历测试（Node）
 * 跑法：node tests/unit-lunar.js
 * 期望值用 .NET ChineseLunisolarCalendar 校准过。
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
delete globalThis.DM;

require(path.join(__dirname, '..', 'js', 'lunar.js'));
const L = globalThis.DM.lunar;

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

function of(y, m, d) { return L.of(new Date(y, m - 1, d)); }
function txt(y, m, d) { return L.text(new Date(y, m - 1, d)); }

t('2026-12-05 是十月廿七', () => {
  eq(of(2026, 12, 5), { year: 2026, month: 10, leap: false, day: 27 });
  eq(txt(2026, 12, 5), '十月廿七');
});

t('2026-02-17 是正月初一', () => {
  eq(of(2026, 2, 17), { year: 2026, month: 1, leap: false, day: 1 });
  eq(txt(2026, 2, 17), '正月初一');
});

t('2026-02-16 是上一年腊月廿九（除夕）', () => {
  eq(of(2026, 2, 16), { year: 2025, month: 12, leap: false, day: 29 });
  eq(txt(2026, 2, 16), '腊月廿九');
});

t('2028-06-23 是闰五月初一', () => {
  eq(of(2028, 6, 23), { year: 2028, month: 5, leap: true, day: 1 });
  eq(txt(2028, 6, 23), '闰五月初一');
});

t('闰月前一天是同月的三十', () => {
  eq(of(2028, 6, 22), { year: 2028, month: 5, leap: false, day: 30 });
});

t('2026-10-01 是八月廿一', () => {
  eq(txt(2026, 10, 1), '八月廿一');
});

t('2100-12-31 在范围内', () => {
  const l = of(2100, 12, 31);
  ok(l && l.year === 2100, '应是 2100 年');
});

t('1901-01-01 超出表范围返回 null', () => {
  eq(of(1901, 1, 1), null);
});

t('1899 年返回 null', () => {
  eq(of(1899, 12, 31), null);
  eq(txt(1899, 12, 31), '');
});

t('monthText / dayText 分开正确', () => {
  const d = new Date(2026, 11, 5);
  eq(L.monthText(d), '十月');
  eq(L.dayText(d), '廿七');
});

t('闰月的 monthText 带「闰」', () => {
  eq(L.monthText(new Date(2028, 5, 23)), '闰五月');
});

t('同一天连续调用结果一致', () => {
  const d = new Date(2026, 11, 5);
  eq(L.of(d), L.of(d));
});

t('范围是 1901-2100', () => {
  eq(L.RANGE, [1901, 2100]);
});

t('表里每个月都有正月初一（抽查 2020-2030）', () => {
  for (let y = 2020; y <= 2030; y++) {
    let hit = null;
    for (let day = 0; day < 60; day++) {
      const d = new Date(y, 0, 1 + day);
      const l = L.of(d);
      if (l && l.month === 1 && l.day === 1 && !l.leap) { hit = d; break; }
    }
    ok(hit, y + ' 年没找到正月初一');
  }
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
