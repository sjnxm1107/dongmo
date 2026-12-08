/* 冬墨 · DeepSeek 谷峰期
 *
 * 规则（2026-08-23 起，北京时间）：
 *   工作日 09:00–12:00、14:00–18:00 是高峰，其余时间低谷；
 *   周六、周日全天按低谷算。低谷价是高峰价的一半。
 *
 * 纯函数，不碰 DOM：Node 里能直接测。
 */
(function (root) {
  'use strict';
  var DM = root.DM = root.DM || {};

  var PEAK = [[540, 720], [840, 1080]];   // 09:00–12:00、14:00–18:00（分钟）
  var BJ_OFFSET = 8 * 60;                 // 北京时间 = UTC+8
  var DAY_MS = 86400000;

  /** 把任意时刻换成「北京时间的墙上时间」——读 getHours/getDay 得到的就是北京的点 */
  function bj(date) {
    var d = date || new Date();
    return new Date(d.getTime() + (d.getTimezoneOffset() + BJ_OFFSET) * 60000);
  }

  function isWeekend(day) { return day === 0 || day === 6; }

  /** 这一天的高峰段（分钟区间）；周末没有 */
  function segmentsOf(day) {
    return isWeekend(day) ? [] : PEAK;
  }

  function minuteOf(d) {
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  }

  /** 'peak' 高峰 / 'off' 低谷 */
  function phaseAt(date) {
    var d = bj(date);
    var mins = minuteOf(d);
    var segs = segmentsOf(d.getDay());
    for (var i = 0; i < segs.length; i++) {
      if (mins >= segs[i][0] && mins < segs[i][1]) return 'peak';
    }
    return 'off';
  }

  /**
   * 下一次切换：{ minutes: 还有多少分钟, phase: 切换后是 'peak' 还是 'off', dayShift }
   * 未来 8 天里找不到边界（理论上不会）返回 null。
   */
  function nextSwitch(date) {
    var d = bj(date);
    var now = minuteOf(d);
    var day = d.getDay();

    var best = null;
    for (var add = 0; add <= 7; add++) {
      var dayIdx = (day + add) % 7;
      var segs = segmentsOf(dayIdx);
      for (var i = 0; i < segs.length; i++) {
        var marks = [
          { at: segs[i][0], phase: 'peak' },
          { at: segs[i][1], phase: 'off' }
        ];
        for (var j = 0; j < marks.length; j++) {
          var total = add * 1440 + marks[j].at;
          if (total <= now) continue;
          if (best == null || total < best.total) {
            best = { total: total, phase: marks[j].phase, day: add };
          }
        }
      }
    }

    if (!best) return null;
    return {
      minutes: best.total - now,
      phase: best.phase,
      dayShift: best.day
    };
  }

  /** 把分钟说成「3 小时 12 分钟」 */
  function leftText(mins) {
    var m = Math.max(0, Math.round(mins));
    if (m < 1) return '不到 1 分钟';
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60);
    var r = m % 60;
    return r ? h + ' 小时 ' + r + ' 分钟' : h + ' 小时';
  }

  /** 一句话说清现在是什么期、多久后变 */
  function describe(date) {
    var d = bj(date);
    var phase = phaseAt(date);
    var sw = nextSwitch(date);
    var weekend = isWeekend(d.getDay());

    if (!sw) {
      return { phase: phase, text: phase === 'peak' ? '高峰' : '低谷（半价）', note: '' };
    }

    var toText = sw.phase === 'peak' ? '转高峰（全价）' : '转低谷（半价）';
    var when = sw.dayShift >= 1 ? '明天 ' : '';
    var text = phase === 'peak' ? '高峰（全价）' : '低谷（半价）';
    var note = when + leftText(sw.minutes) + '后' + toText;
    if (weekend && phase === 'off') {
      text = '低谷（半价）';
      note = '周末全天低谷 · ' + leftText(sw.minutes) + '后转高峰（全价）';
    }
    return { phase: phase, text: text, note: note };
  }

  DM.price = {
    PEAK: PEAK,
    bj: bj,
    isWeekend: isWeekend,
    segmentsOf: segmentsOf,
    phaseAt: phaseAt,
    nextSwitch: nextSwitch,
    leftText: leftText,
    describe: describe
  };
})(typeof window !== 'undefined' ? window : globalThis);
