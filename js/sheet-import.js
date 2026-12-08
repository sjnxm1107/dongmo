/* 冬墨 · 导入课表
 * 从 Excel 复制课表区域，粘贴进来识别。
 * 教务系统导出的格子长这样：
 *   电子政务【001】
 *   [王丽丽]
 *   [1-8周][汇文楼-463]
 *   第3-4节
 * 一个格子可能塞好几门课（用逗号分隔），每门课都有自己结尾的「第N-M节」。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  var parsed = [];   // 最近一次识别的结果

  /* ---------------- 周次 ---------------- */

  function parseWeeks(raw) {
    var s = String(raw || '').replace(/周/g, '').replace(/\s/g, '');
    if (!s) return [];
    var out = [];
    s.split(',').forEach(function (part) {
      if (!part) return;
      var r = part.match(/^(\d+)-(\d+)$/);
      if (r) {
        var a = +r[1], b = +r[2];
        for (var i = a; i <= b && i <= 30; i++) out.push(i);
      } else if (/^\d+$/.test(part)) {
        out.push(+part);
      }
    });
    return out.filter(function (v, i, arr) { return arr.indexOf(v) === i; })
      .sort(function (a, b) { return a - b; });
  }

  /* ---------------- 单门课 ---------------- */

  function parseOne(body, startSlot, endSlot) {
    var lines = String(body || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) return null;

    var first = lines[0];
    var name = first.replace(/【\d*】/g, '').trim();
    if (!name) return null;

    var teacher = '', location = '', note = '', weeks = [];
    var bracket = /^\[([^\]]*)\]\[([^\]]*)\]$/;

    for (var i = 1; i < lines.length; i++) {
      var ln = lines[i];

      // [1-8周][汇文楼-463] 连写
      var two = ln.match(bracket);
      if (two) {
        if (two[1].indexOf('周') >= 0) weeks = parseWeeks(two[1]);
        if (two[2]) location = two[2].trim();
        continue;
      }

      var one = ln.match(/^\[([^\]]*)\]$/);
      if (one) {
        var v = one[1].trim();
        if (v.indexOf('周') >= 0) weeks = parseWeeks(v);
        else if (!teacher) teacher = v;
        else if (!location) location = v;
        continue;
      }

      // 没有方括号的行：英语等级:xxx / 羽毛球 —— 当备注
      if (!note) note = ln.slice(0, 100);
    }

    return {
      name: name.slice(0, 40),
      teacher: teacher.slice(0, 20),
      location: location.slice(0, 30),
      weeks: weeks,
      note: note,
      startSlot: startSlot,
      endSlot: endSlot
    };
  }

  /** 一个格子按结尾的「第N-M节」切成若干门课 */
  function splitCell(text) {
    var out = [];
    var re = /([\s\S]*?)第\s*(\d+)\s*-\s*(\d+)\s*节/g;
    var m;
    while ((m = re.exec(text))) {
      var p = parseOne(m[1], +m[2], +m[3]);
      if (p) out.push(p);
    }
    return out;
  }

  /* ---------------- 整张表 ---------------- */

  /**
   * 按制表符 / 换行切，但引号内的内容不切。
   * Excel 复制多行单元格时会给整个格子加双引号，格里的换行才不会被当成表格行。
   */
  function parseCSV(text) {
    var rows = [], row = [], cur = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === '\t') {
        row.push(cur); cur = '';
      } else if (ch === '\n') {
        row.push(cur); rows.push(row); row = []; cur = '';
      } else if (ch === '\r') {
        // 换行符的另一半，忽略
      } else {
        cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /**
   * 解析粘贴进来的文本，返回 { courses: [], errors: [] }
   * 表头行认「星期一…星期日」，表格行认首列的「第N-M节」。
   */
  function parseSheet(text) {
    var rows = parseCSV(String(text || ''));
    if (!rows.length) return { courses: [], errors: ['没有内容'] };

    // 1. 找表头：一行里出现 ≥3 个「星期X」
    var dayOfCol = {};
    var headIdx = -1;
    for (var i = 0; i < rows.length; i++) {
      var tmp = {};
      var hits = 0;
      for (var j = 0; j < rows[i].length; j++) {
        var m = String(rows[i][j] || '').trim().match(/^星期([一二三四五六日天])$/);
        if (m) {
          var num = '一二三四五六日'.indexOf(m[1]) + 1;
          if (m[1] === '天') num = 7;
          tmp[j] = num;
          hits++;
        }
      }
      if (hits >= 3) { headIdx = i; dayOfCol = tmp; break; }
    }

    if (headIdx < 0) return { courses: [], errors: ['没找到「星期一…星期日」那一行表头'] };

    // 2. 表格行：首列是「第N-M节」
    var rowRe = /^第\s*(\d+)\s*-\s*(\d+)\s*节$/;
    var all = [];
    var errors = [];
    var foundRow = false;

    for (var r = headIdx + 1; r < rows.length; r++) {
      var row = rows[r];
      if (!row || !row.length) continue;

      var label = String(row[0] || '').trim();
      if (!rowRe.test(label)) continue;
      foundRow = true;

      for (var c = 0; c < row.length; c++) {
        var day = dayOfCol[c];
        if (!day) continue;

        var cell = String(row[c] || '').trim();
        if (!cell) continue;

        var found = splitCell(cell);
        if (!found.length) errors.push('第 ' + label + ' 那行、星期' + day + ' 的格子没认出来');
        found.forEach(function (p) {
          p.day = day;
          all.push(p);
        });
      }
    }

    if (!foundRow) return { courses: [], errors: ['表头下面没找到「第1-2节」这样的行'] };

    // 3. 去重：课名 + 老师 + 星期 + 节次 + 周次 + 教室 全同只留一条
    var seen = {};
    var out = [];
    all.forEach(function (p) {
      var key = [p.name, p.teacher, p.day, p.startSlot, p.endSlot, p.weeks.join(','), p.location].join('|');
      if (seen[key]) return;
      seen[key] = 1;
      out.push(p);
    });

    return { courses: out, errors: errors };
  }

  /* ---------------- 界面 ---------------- */

  function tplPreview(res) {
    if (!res) return '';
    if (!res.courses.length) {
      return '<div class="empty">什么都没认出来。' +
        (res.errors.length ? '<br><span class="dim">' + res.errors.slice(0, 3).map(U.esc).join('；') + '</span>' : '') +
        '</div>';
    }

    var rows = res.courses.map(function (p, i) {
      return '<label class="sheetrow">' +
        '<input type="checkbox" class="sheetrow__ck" data-i="' + i + '" checked>' +
        '<span class="sheetrow__main">' +
        '<b>' + U.esc(p.name) + '</b>' +
        '<span class="dim"> · 周' + '一二三四五六日'.charAt(p.day - 1) +
        ' · 第' + p.startSlot + '-' + p.endSlot + '节' +
        ' · ' + (p.weeks.length ? U.ranges(p.weeks) : '每周') +
        (p.location ? ' · ' + U.esc(p.location) : '') +
        (p.teacher ? ' · ' + U.esc(p.teacher) : '') +
        '</span></span></label>';
    }).join('');

    return '<div class="sheetres">' +
      '<div class="sheetres__head">识别到 <b>' + res.courses.length + '</b> 门课' +
      (res.errors.length ? '（<span class="is-warn">' + res.errors.length + ' 处没认出来</span>）' : '') +
      '</div>' + rows +
      (res.errors.length
        ? '<div class="dim" style="font-size:12px;margin-top:6px">' + res.errors.slice(0, 4).map(U.esc).join('<br>') + '</div>'
        : '') +
      '</div>';
  }

  function open() {
    parsed = [];

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn" type="button" data-act="parse">识别</button>' +
      '<button class="btn btn--primary" type="button" data-act="apply" disabled>导入</button>';

    DM.ui.openDrawer({
      title: '导入课表',
      body:
        '<p class="dim" style="margin-bottom:10px;font-size:12.5px;line-height:1.7">' +
        '在 Excel 里选中整个课表区域（连表头一起，从「星期一」那行开始）→ Ctrl+C → 粘到下面。' +
        '</p>' +
        '<textarea class="input sheet-input" id="sheet-text" spellcheck="false" ' +
        'placeholder="把从 Excel 复制的内容粘贴到这里"></textarea>' +
        '<div id="sheet-result" style="margin-top:12px"></div>',
      footer: foot,
      onMount: function (el) {
        var ta = el.querySelector('#sheet-text');
        var out = el.querySelector('#sheet-result');
        var applyBtn = el.querySelector('[data-act="apply"]');

        ta.addEventListener('paste', function () {
          setTimeout(function () { applyBtn.disabled = true; }, 0);
        });

        el.addEventListener('click', function (ev) {
          if (ev.target.closest('[data-act="cancel"]')) { DM.ui.closeDrawer(); return; }

          if (ev.target.closest('[data-act="parse"]')) {
            var res = parseSheet(ta.value);
            parsed = res.courses;
            out.innerHTML = tplPreview(res);
            applyBtn.disabled = !res.courses.length;
            return;
          }

          if (ev.target.closest('[data-act="apply"]')) {
            var picked = [];
            el.querySelectorAll('.sheetrow__ck').forEach(function (ck) {
              if (ck.checked) {
                var p = parsed[+ck.dataset.i];
                if (p) picked.push(p);
              }
            });
            if (!picked.length) { DM.ui.toast('一门都没选'); return; }

            DM.ui.confirm({
              title: '导入课表',
              text: '导入 ' + picked.length + ' 门课，会先清空现在的课表。继续？',
              okText: '导入',
              danger: true
            }).then(function (ok) {
              if (!ok) return;

              var list = DM.store.get('courses');
              // 全量替换：旧课的 id 记成删除记录。
              // 不记的话，同步推送前的那次「先拉后合」会把云端旧课表又加回来。
              list.forEach(function (old) {
                if (old && old.id) DM.store.tombstone('courses', old.id);
              });
              list.length = 0;
              picked.forEach(function (p) {
                list.push({
                  id: U.uid('c'),
                  name: p.name,
                  teacher: p.teacher,
                  location: p.location,
                  day: p.day,
                  startSlot: p.startSlot,
                  endSlot: p.endSlot,
                  weeks: p.weeks.slice(),
                  note: p.note
                });
              });
              DM.store.save('courses');
              DM.store.save('deleted');

              DM.ui.closeDrawer();
              DM.ui.toast('导入了 ' + picked.length + ' 门课');
              if (DM.page.courses && DM.page.courses.render) DM.page.courses.render();
            });
            return;
          }
        });
      }
    });
  }

  DM.sheetImport = {
    open: open,
    // 给测试用
    parse: parseSheet,
    parseWeeks: parseWeeks,
    splitCell: splitCell
  };
})(window);
