/* 冬墨 · 设置与备份
 * 学期、节次时间、导出、导入、快照恢复。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  var VERSION = '1.11.1';

  function settings() { return DM.store.get('settings'); }

  /* ---------------- 导出 ---------------- */

  function doExport() {
    var obj = DM.store.exportObject();
    var json = JSON.stringify(obj, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '冬墨备份-' + U.todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1200);
    DM.store.markExported();
    DM.ui.toast('备份已导出');
  }

  /* ---------------- 导入 ---------------- */

  function doImport(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var obj = null;
      try { obj = JSON.parse(String(reader.result)); } catch (e) { obj = null; }
      applyImport(obj);
    };
    reader.onerror = function () { DM.ui.toast('读取文件失败'); };
    reader.readAsText(file, 'utf-8');
  }

  /** 校验 → 预览 → 确认 → 强制快照 → 覆盖 */
  function applyImport(obj) {
    var err = DM.store.validateImport(obj);
    if (err) { DM.ui.toast(err); return; }

    var p = DM.store.importPreview(obj);
    var text = '会用备份里的数据替换现在的全部内容。备份里：课程 ' + p.courses +
      ' 门、计划 ' + p.plans + ' 条、打卡 ' + p.logs + ' 次、体重 ' + p.body + ' 条。';

    DM.ui.confirm({
      title: '导入备份',
      text: text,
      okText: '覆盖导入',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      try {
        DM.store.forceSnapshot();     // 导入前先留一份
        DM.store.applyAll(obj.data);
        DM.ui.toast('导入完成，正在刷新');
        setTimeout(function () { location.reload(); }, 500);
      } catch (e) {
        DM.ui.banner('导入失败：' + ((e && e.name) || e), { actionLabel: '导出当前数据', onAction: doExport });
      }
    });
  }

  /** 导入面板：拖文件进来，或者直接粘贴备份内容 */
  function openImportPanel() {
    var body = '<p class="modal__text" style="margin-bottom:10px">' +
      '把导出的备份文件拖进下面的框；或者用记事本打开备份，全选复制，粘到下面的输入框。</p>' +
      '<div class="dropzone" id="drop">把文件拖到这里</div>' +
      '<textarea class="textarea" id="paste" placeholder="或者把备份内容粘贴到这里（以 { 开头）" ' +
      'style="min-height:130px;margin-top:10px;font-family:var(--mono);font-size:12.5px"></textarea>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn btn--primary" type="button" data-act="go">导入这段内容</button>';

    var box = DM.ui.openModal({ title: '导入备份', body: body, footer: foot });
    var drop = box.querySelector('#drop');
    var paste = box.querySelector('#paste');

    drop.addEventListener('dragover', function (e) {
      e.preventDefault();
      drop.classList.add('is-over');
    });
    drop.addEventListener('dragleave', function () { drop.classList.remove('is-over'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault();
      drop.classList.remove('is-over');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) { DM.ui.toast('没读到文件'); return; }
      DM.ui.closeModal();
      doImport(f);
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (!e.target.closest('[data-act="go"]')) return;

      var txt = String(paste.value || '').trim();
      if (!txt) { DM.ui.toast('先把备份内容粘进来'); return; }
      var obj = null;
      try { obj = JSON.parse(txt); } catch (err) { obj = null; }
      DM.ui.closeModal();
      applyImport(obj);
    });
  }

  /* ---------------- 快照恢复 ---------------- */

  function openSnapshots() {
    var list = DM.store.snapshotList();
    if (!list.length) { DM.ui.toast('还没有快照'); return; }

    var rows = list.slice().reverse().map(function (s) {
      return '<div class="snaprow">' +
        '<span>' + s.date + '</span>' +
        '<span class="dim">课程 ' + s.counts.courses + ' · 计划 ' + s.counts.plans +
        ' · 打卡 ' + s.counts.logs + ' · 体重 ' + s.counts.body + '</span>' +
        '<button class="btn btn--sm" type="button" data-snap="' + s.date + '">恢复</button>' +
        '</div>';
    }).join('');

    var box = DM.ui.openModal({
      title: '最近的快照',
      body: '<p class="modal__text" style="margin-bottom:10px">每天首次打开冬墨时自动存一份，保留最近 7 天。</p>' + rows,
      footer: '<button class="btn btn--ghost" type="button" data-act="close">关闭</button>'
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="close"]')) { DM.ui.closeModal(); return; }
      var b = e.target.closest('[data-snap]');
      if (!b) return;
      var date = b.dataset.snap;
      DM.ui.confirm({
        title: '恢复快照',
        text: '会用 ' + date + ' 的快照替换现在的数据。',
        okText: '恢复',
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        // 恢复前先把当前数据存成今天的快照，误点了还能退回来
        try { DM.store.forceSnapshot(); } catch (e) { /* 存快照失败不阻止恢复 */ }
        DM.store.restoreSnapshot(date);
        DM.ui.toast('已恢复，正在刷新');
        setTimeout(function () { location.reload(); }, 500);
      });
    });
  }

  /* ---------------- 面板 ---------------- */

  function slotInputs() {
    var list = settings().slotTimes;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      html += '<label class="slot"><span>' + (i + 1) + '</span>' +
        '<input class="input" type="time" data-slot="' + i + '" value="' + U.esc(list[i]) + '"></label>';
    }
    return '<div class="slots">' + html + '</div>';
  }

  function lastSnapText() {
    var meta = DM.store.metaInfo();
    return meta && meta.lastSnapshot ? meta.lastSnapshot : '还没有';
  }

  function lastExportText() {
    var meta = DM.store.metaInfo();
    if (!meta || !meta.lastExportAt) return '还没导出过';
    var d = new Date(meta.lastExportAt);
    var days = U.daysBetween(d, new Date());
    if (days <= 0) return '今天';
    return days + ' 天前';
  }

  function openSettings() {
    var st = settings();

    var body = '<div class="field">' +
      '<label class="field__label" for="s-term">学期名</label>' +
      '<input class="input" id="s-term" maxlength="30" value="' + U.esc(st.termName) + '">' +
      '</div>' +
      '<div class="field">' +
      '<label class="field__label" for="s-start">开学日（第 1 周的周一）</label>' +
      '<input class="input" type="date" id="s-start" value="' + U.esc(st.termStart) + '">' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label class="field__label" for="s-height">身高 (cm)</label>' +
      '<input class="input" type="number" id="s-height" min="100" max="250" value="' +
      U.esc(String(st.height || 173)) + '"></div>' +
      '<div class="field"><label class="field__label" for="s-age">年龄</label>' +
      '<input class="input" type="number" id="s-age" min="5" max="100" value="' +
      U.esc(String(st.age || 20)) + '"></div>' +
      '</div>' +
      '<div class="field">' +
      '<label class="field__label" for="s-sex">性别（体脂公式用）</label>' +
      '<select class="select" id="s-sex">' +
      '<option value="1"' + (st.sex !== 0 ? ' selected' : '') + '>男</option>' +
      '<option value="0"' + (st.sex === 0 ? ' selected' : '') + '>女</option>' +
      '</select>' +
      '</div>' +
      '<div class="field">' +
      '<label class="field__label" for="s-gap">播报节奏（秒 / 次）</label>' +
      '<input class="input" type="number" id="s-gap" min="1" max="20" value="' +
      U.esc(String(st.speakGap || 3)) + '">' +
      '<p class="dim" style="font-size:12px;margin-top:4px">训练播报时，多久数一个数（动作里单独设了以动作为准）</p>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">节次时间</span>' + slotInputs() +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">备份</span>' +
      '<p class="modal__text" style="margin-bottom:8px">' +
      '上次自动快照：' + lastSnapText() + '<br>上次导出：' + lastExportText() + '</p>' +
      '<div class="btnrow">' +
      '<button class="btn" type="button" data-act="export">' + icon('download') + '导出备份</button>' +
      '<button class="btn" type="button" data-act="import-pick">' + icon('upload') + '导入</button>' +
      '<button class="btn btn--ghost" type="button" data-act="snaps">快照</button>' +
      '</div>' +
      '</div>' +
      '<p class="dim" style="font-size:12.5px">冬墨 v' + VERSION + ' · 数据只存在这台电脑的浏览器里</p>';

    var box = DM.ui.openModal({
      title: '设置',
      body: body,
      footer: '<button class="btn btn--primary" type="button" data-act="save">保存</button>'
    });

    box.addEventListener('click', function (e) {
      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      var act = actEl.dataset.act;

      if (act === 'export') { doExport(); return; }
      if (act === 'import-pick') { openImportPanel(); return; }
      if (act === 'snaps') { openSnapshots(); return; }

      if (act !== 'save') return;

      var name = (box.querySelector('#s-term').value || '').trim().slice(0, 30);
      var start = box.querySelector('#s-start').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { DM.ui.toast('开学日格式不对'); return; }

      var times = [];
      var inputs = box.querySelectorAll('[data-slot]');
      for (var i = 0; i < inputs.length; i++) {
        var v = inputs[i].value;
        if (!/^\d{1,2}:\d{2}$/.test(v)) { DM.ui.toast('第 ' + (i + 1) + ' 节时间没填对'); return; }
        times.push(v);
      }

      st.termName = name || st.termName;
      st.termStart = start;
      st.slotTimes = times;

      var h = parseInt(box.querySelector('#s-height').value, 10);
      var age = parseInt(box.querySelector('#s-age').value, 10);
      if (isFinite(h) && h >= 100 && h <= 250) st.height = h;
      if (isFinite(age) && age >= 5 && age <= 100) st.age = age;
      st.sex = box.querySelector('#s-sex').value === '0' ? 0 : 1;

      var gap = parseInt(box.querySelector('#s-gap').value, 10);
      if (isFinite(gap) && gap >= 1 && gap <= 20) st.speakGap = gap;

      DM.store.save('settings');
      DM.ui.closeModal();
      DM.renderCurrent();
      DM.ui.toast('设置已保存');
    });
  }

  DM.openSettings = openSettings;
  DM.exportBackup = doExport;
  DM.VERSION_TEXT = VERSION;
})(window);
