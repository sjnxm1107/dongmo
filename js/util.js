/* 冬墨 · 基础工具
 * 只依赖标准库，不碰 DOM 的部分可以在 Node 里跑（用于单元测试）。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var DAY_MS = 86400000;
  var WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------------- 日期 ---------------- */

  function today() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function dateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDate(s) {
    var p = String(s || '').split('-');
    return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  }

  function todayStr() { return dateStr(today()); }

  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  /** 所在周的周一（周一为一周起点） */
  function mondayOf(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var wd = x.getDay();
    return addDays(x, wd === 0 ? -6 : 1 - wd);
  }

  /** 第几周，从 termStart 所在周算第 1 周 */
  function weekOf(d, termStart) {
    var a = mondayOf(d);
    var b = mondayOf(parseDate(termStart));
    var days = Math.round((a.getTime() - b.getTime()) / DAY_MS);
    return Math.floor(days / 7) + 1;
  }

  /** 第 n 周的 7 个日期 */
  function weekDates(termStart, weekNo) {
    var base = addDays(mondayOf(parseDate(termStart)), (weekNo - 1) * 7);
    var out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(base, i));
    return out;
  }

  function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }

  function daysBetween(a, b) {
    var x = new Date(a.getFullYear(), a.getMonth(), a.getDate());
    var y = new Date(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((y.getTime() - x.getTime()) / DAY_MS);
  }

  function nowIso() { return new Date().toISOString(); }

  function weekdayCN(d) { return WEEK_CN[d.getDay()]; }

  function monthDayCN(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }

  function dateCN(d) { return monthDayCN(d) + ' ' + weekdayCN(d); }

  /** 相对时间：今天 10:24 / 昨天 21:04 / 12/03 09:15 */
  function fmtWhen(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var hh = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (isSameDay(d, now)) return '今天 ' + hh;
    if (isSameDay(d, addDays(now, -1))) return '昨天 ' + hh;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hh;
  }

  /** 'HH:MM' -> 分钟 */
  function hhmmToMin(s) {    var p = String(s == null ? '' : s).split(':');
    var h = +p[0] || 0, m = +p[1] || 0;
    return h * 60 + m;
  }

  /** 分钟 -> 'HH:MM' */
  function minToHHMM(m) {
    m = Math.max(0, Math.round(m));
    return pad2(Math.floor(m / 60) % 24) + ':' + pad2(m % 60);
  }

  /* ---------------- 杂项 ---------------- */

  var seq = 0;
  function uid(prefix) {
    seq += 1;
    return (prefix || 'x') + '-' + Date.now().toString(36) + '-' + seq.toString(36);
  }

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clone(v) {
    if (v == null) return v;
    return JSON.parse(JSON.stringify(v));
  }

  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }

  function isObj(v) { return v != null && typeof v === 'object' && !isArr(v); }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  /** 计划排序：未完成在前 → 重要在前 → 添加时间升序 */
  function comparePlan(a, b) {
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;
    if (!!a.important !== !!b.important) return a.important ? -1 : 1;
    var x = String(a.createdAt || '');
    var y = String(b.createdAt || '');
    return x < y ? -1 : (x > y ? 1 : 0);
  }

  /** 按日期升序 */
  function compareByDate(a, b) {
    var x = String(a.date || '');
    var y = String(b.date || '');
    return x < y ? -1 : (x > y ? 1 : 0);
  }

  function sum(arr, fn) {
    var t = 0;
    for (var i = 0; i < arr.length; i++) t += fn(arr[i], i) || 0;
    return t;
  }

  /** 把周次数组压成区间文本：[1,2,3,5] -> '1-3、5' */
  function ranges(nums) {
    var a = (nums || []).slice().sort(function (x, y) { return x - y; });
    var out = [], start = null, prev = null;
    for (var i = 0; i < a.length; i++) {
      var n = a[i];
      if (start === null) { start = n; prev = n; continue; }
      if (n === prev + 1) { prev = n; continue; }
      out.push(start === prev ? String(start) : start + '-' + prev);
      start = n; prev = n;
    }
    if (start !== null) out.push(start === prev ? String(start) : start + '-' + prev);
    return out.join('、');
  }

  DM.util = {
    DAY_MS: DAY_MS,
    WEEK_CN: WEEK_CN,
    pad2: pad2,
    today: today,
    todayStr: todayStr,
    dateStr: dateStr,
    parseDate: parseDate,
    addDays: addDays,
    mondayOf: mondayOf,
    weekOf: weekOf,
    weekDates: weekDates,
    isSameDay: isSameDay,
    daysBetween: daysBetween,
    nowIso: nowIso,
    weekdayCN: weekdayCN,
    monthDayCN: monthDayCN,
    dateCN: dateCN,
    fmtWhen: fmtWhen,
    hhmmToMin: hhmmToMin,
    minToHHMM: minToHHMM,
    uid: uid,
    clamp: clamp,
    esc: esc,
    clone: clone,
    isArr: isArr,
    isObj: isObj,
    debounce: debounce,
    comparePlan: comparePlan,
    compareByDate: compareByDate,
    sum: sum,
    ranges: ranges
  };
})(typeof window !== 'undefined' ? window : globalThis);
