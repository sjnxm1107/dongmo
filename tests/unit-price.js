/* 冬墨 · DeepSeek 谷峰期测试（Node）
 * 跑法：node tests/unit-price.js
 * 规则：工作日 9-12、14-18 高峰；周末全天低谷（北京时间）。
 */
'use strict';

const path = require('path');
globalThis.DM = globalThis.DM || {};
require(path.join(__dirname, '..', 'js', 'price.js'));

const P = globalThis.DM.price;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  ✗ ' + name + (extra ? '  → ' + extra : ''));
}
function eq(actual, expect, name) {
  ok(actual === expect, name, '期望 ' + expect + '，实际 ' + actual);
}
function near(actual, expect, name, tol) {
  ok(Math.abs(actual - expect) <= (tol || 1), name, '期望 ' + expect + '，实际 ' + actual);
}

/** 北京时间 → Date（UTC 表示） */
function bj(y, m, d, h, min) {
  return new Date(Date.UTC(y, m - 1, d, h - 8, min || 0, 0));
}

console.log('DeepSeek 谷峰期');

/* 2026-12-08 是周二 */
eq(P.phaseAt(bj(2026, 12, 8, 8, 0)), 'off', '周二 08:00 是低谷');
eq(P.phaseAt(bj(2026, 12, 8, 9, 0)), 'peak', '周二 09:00 进高峰');
eq(P.phaseAt(bj(2026, 12, 8, 11, 59)), 'peak', '周二 11:59 还在高峰');
eq(P.phaseAt(bj(2026, 12, 8, 12, 0)), 'off', '周二 12:00 回低谷');
eq(P.phaseAt(bj(2026, 12, 8, 13, 59)), 'off', '周二 13:59 低谷');
eq(P.phaseAt(bj(2026, 12, 8, 14, 0)), 'peak', '周二 14:00 进高峰');
eq(P.phaseAt(bj(2026, 12, 8, 18, 0)), 'off', '周二 18:00 回低谷');

/* 下一次切换 */
near(P.nextSwitch(bj(2026, 12, 8, 8, 0)).minutes, 60, '08:00 距 09:00 还有 60 分钟');
eq(P.nextSwitch(bj(2026, 12, 8, 8, 0)).phase, 'peak', '08:00 下一次是转高峰');
near(P.nextSwitch(bj(2026, 12, 8, 10, 30)).minutes, 90, '10:30 距 12:00 还有 90 分钟');
eq(P.nextSwitch(bj(2026, 12, 8, 10, 30)).phase, 'off', '10:30 下一次是转低谷');
near(P.nextSwitch(bj(2026, 12, 8, 18, 30)).minutes, 870, '18:30 距明天 09:00 还有 870 分钟');
eq(P.nextSwitch(bj(2026, 12, 8, 18, 30)).dayShift, 1, '18:30 的下一次在明天');

/* 周末全天低谷：2026-12-12 周六、12-13 周日 */
eq(P.phaseAt(bj(2026, 12, 12, 10, 0)), 'off', '周六 10:00 是低谷');
eq(P.phaseAt(bj(2026, 12, 13, 15, 0)), 'off', '周日 15:00 是低谷');
near(P.nextSwitch(bj(2026, 12, 12, 10, 0)).minutes, 47 * 60, '周六 10:00 距周一 09:00 还有 47 小时');
eq(P.nextSwitch(bj(2026, 12, 12, 10, 0)).phase, 'peak', '周六下一次是周一转高峰');

/* 文案 */
const d1 = P.describe(bj(2026, 12, 8, 10, 30));
eq(d1.phase, 'peak', 'describe 10:30 是高峰');
ok(/12:00|90 分钟|1 小时 30 分钟/.test(d1.note) || d1.note.indexOf('1 小时 30 分钟') >= 0, 'describe 里有倒计时', d1.note);

const d2 = P.describe(bj(2026, 12, 8, 8, 0));
eq(d2.phase, 'off', 'describe 08:00 是低谷');
ok(d2.text.indexOf('低谷') >= 0, 'describe 低谷文案');

const d3 = P.describe(bj(2026, 12, 12, 10, 0));
ok(d3.note.indexOf('周末') >= 0, '周末文案带「周末」', d3.note);

/* 分钟转文字 */
eq(P.leftText(0), '不到 1 分钟', 'leftText(0)');
eq(P.leftText(45), '45 分钟', 'leftText(45)');
eq(P.leftText(60), '1 小时', 'leftText(60)');
eq(P.leftText(192), '3 小时 12 分钟', 'leftText(192)');

console.log('\n通过 ' + pass + ' / 失败 ' + fail + ' / 共 ' + (pass + fail));
if (fail) process.exit(1);
