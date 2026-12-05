/* 冬墨 · 课表导入解析测试（Node）
 * 跑法：node tests/unit-sheet.js
 */
'use strict';

const path = require('path');

globalThis.window = globalThis;
delete globalThis.DM;

const JS = path.join(__dirname, '..', 'js');
require(path.join(JS, 'util.js'));
require(path.join(JS, 'logic.js'));
globalThis.DM.ui = { icon: () => '', openDrawer: () => {} };
globalThis.localStorage = (function () {
  const m = new Map();
  return {
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); }
  };
})();
require(path.join(JS, 'sheet-import.js'));

const U = globalThis.DM.util;
const S = globalThis.DM.sheetImport;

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

/* ---------- 周次 ---------- */

t('parseWeeks：区间 + 多段', () => {
  eq(S.parseWeeks('1-10,12-16周'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16]);
});

t('parseWeeks：单周', () => {
  eq(S.parseWeeks('12周'), [12]);
});

t('parseWeeks：散点', () => {
  eq(S.parseWeeks('3,11周'), [3, 11]);
});

t('parseWeeks：去重并排序', () => {
  eq(S.parseWeeks('5,5,3,1-2周'), [1, 2, 3, 5]);
});

t('parseWeeks：空字符串返回空数组', () => {
  eq(S.parseWeeks(''), []);
});

/* ---------- 单个格子切课 ---------- */

t('splitCell：一个格子只有一门课', () => {
  const text = '电子政务【001】\n[王丽丽]\n[1-8周][汇文楼-463]\n第3-4节';
  const r = S.splitCell(text);
  eq(r.length, 1);
  eq(r[0].name, '电子政务');
  eq(r[0].teacher, '王丽丽');
  eq(r[0].location, '汇文楼-463');
  eq(r[0].startSlot, 3);
  eq(r[0].endSlot, 4);
});

t('splitCell：一个格子塞了两门课（地点不同）', () => {
  const text = '科技档案管理学【001】\n[孙宇航]\n[1-6,8-10周][汇文楼-553]\n第9-11节,' +
    '科技档案管理学【001】\n[孙宇航]\n[7周][实践2]\n第9-11节';
  const r = S.splitCell(text);
  eq(r.length, 2);
  eq(r[0].location, '汇文楼-553');
  eq(r[1].location, '实践2');
  eq(r[0].endSlot, 11);
});

t('splitCell：带「英语等级」备注的课', () => {
  const text = '大学英语A（Ⅲ）【019】\n英语等级:无等级\n[佐媛]\n[1-16周][3号楼-209]\n第1-2节';
  const r = S.splitCell(text);
  eq(r.length, 1);
  eq(r[0].name, '大学英语A（Ⅲ）');
  eq(r[0].teacher, '佐媛');
  eq(r[0].note, '英语等级:无等级');
});

t('splitCell：课名里的【课号】被去掉', () => {
  const r = S.splitCell('马克思主义基本原理【039】\n[董柯]\n[1-16周][3号楼-615]\n第1-2节');
  eq(r[0].name, '马克思主义基本原理');
});

/* ---------- 整张表 ---------- */

/** 模拟 Excel 复制：含换行的格子用双引号包起来 */
function q(v) {
  var s = String(v == null ? '' : v);
  if (s.indexOf('\n') >= 0 || s.indexOf('\t') >= 0 || s.indexOf('"') >= 0) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}
function rowsToText(rows) {
  return rows.map(function (r) { return r.map(q).join('\t'); }).join('\r\n');
}

t('parseSheet：三列简单网格，认出 3 门课', () => {
  const text = rowsToText([
    ['', '星期一', '星期二', '星期三'],
    ['第1-2节',
      '马克思主义基本原理【039】\n[董柯]\n[1-10,12-16周][3号楼-615]\n第1-2节',
      '电子政务【001】\n[王丽丽]\n[6-10周][1号楼-4k]\n第1-2节',
      '信息检索【001】\n[周丽霞]\n[1-12周][1号楼-4i]\n第1-2节']
  ]);
  const res = S.parse(text);
  eq(res.courses.length, 3);
  eq(res.errors.length, 0);

  const may = res.courses.find(c => c.name === '马克思主义基本原理');
  eq(may.day, 1);
  eq(may.startSlot, 1);
  eq(may.endSlot, 2);
  eq(may.teacher, '董柯');
  eq(may.location, '3号楼-615');
  eq(may.weeks.length, 15);

  const ec = res.courses.find(c => c.name === '电子政务');
  eq(ec.day, 2);
  eq(ec.weeks, [6, 7, 8, 9, 10]);
});

t('parseSheet：表头前后有标题行也能认', () => {
  const text = rowsToText([
    ['2026-2027第一学期贾立冬学生课表'],
    [],
    ['', '星期一', '星期二', '星期三'],
    ['第3-4节', '电子政务【001】\n[王丽丽]\n[1-8周][汇文楼-463]\n第3-4节', '', '']
  ]);
  const res = S.parse(text);
  eq(res.courses.length, 1);
  eq(res.courses[0].location, '汇文楼-463');
  eq(res.courses[0].day, 1);
});

t('parseSheet：没有表头要报错', () => {
  const res = S.parse('随便一些文字\n第二行');
  eq(res.courses.length, 0);
  ok(res.errors.length > 0, '应给出原因');
});

t('parseSheet：同一门课在两行重复，只留一条', () => {
  const text = rowsToText([
    ['', '星期一', '星期二', '星期三'],
    ['第9-10节', '科技档案管理学【001】\n[孙宇航]\n[1-10周][汇文楼-553]\n第9-11节', '', ''],
    ['第11-12节', '科技档案管理学【001】\n[孙宇航]\n[1-10周][汇文楼-553]\n第9-11节', '', '']
  ]);
  const res = S.parse(text);
  eq(res.courses.length, 1);
});

t('parseSheet：空单元格不产生空课', () => {
  const text = rowsToText([
    ['', '星期一', '星期二', '星期三'],
    ['第1-2节', '', '', ''],
    ['第3-4节', '', '', '']
  ]);
  eq(S.parse(text).courses.length, 0);
});

t('parseSheet：原文里的「实践2」当教室保留', () => {
  const text = rowsToText([
    ['', '星期一', '星期二', '星期三'],
    ['第1-2节', '龙江记忆【001】\n[朱天梅]\n[12周][实践3]\n第1-2节', '', '']
  ]);
  const res = S.parse(text);
  eq(res.courses.length, 1);
  eq(res.courses[0].location, '实践3');
  eq(res.courses[0].weeks, [12]);
});

t('parseSheet：一个格子塞两门课，都认出来', () => {
  const text = rowsToText([
    ['', '星期一', '星期二', '星期三'],
    ['第9-10节',
      '科技档案管理学【001】\n[孙宇航]\n[1-6,8-10周][汇文楼-553]\n第9-11节,' +
      '科技档案管理学【001】\n[孙宇航]\n[7周][实践2]\n第9-11节', '', '']
  ]);
  const res = S.parse(text);
  eq(res.courses.length, 2);
  eq(res.courses.map(c => c.location).sort(), ['实践2', '汇文楼-553']);
});

console.log('');
for (const f of fails) console.log('  FAIL  ' + f.name + '\n        ' + f.msg);
console.log('  通过 ' + pass + ' / 失败 ' + fails.length + ' / 共 ' + (pass + fails.length));
process.exit(fails.length ? 1 : 0);
