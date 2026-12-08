/* 冬墨 · 设置与备份
 * 学期、节次时间、导出、导入、快照恢复。
 */
(function (root) {
  'use strict';
  var DM = root.DM;
  var U = DM.util;
  var icon = function (n) { return DM.ui.icon(n); };

  var VERSION = '1.20.2';

  /** 1.18.0 → 11800000，和发版脚本、APK 的 versionCode 必须是同一个公式 */
  function versionCode(v) {
    var p = String(v || '').split('.');
    function n(x) { var k = parseInt(x, 10); return isFinite(k) ? k : 0; }
    return n(p[0]) * 10000000 + n(p[1]) * 100000 + n(p[2]) * 100;
  }

  function settings() { return DM.store.get('settings'); }

  /* ---------------- 导出数据包 ---------------- */

  function isPhone() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  }

  /** 生成数据包（带来源信息，方便对面认） */
  function buildPackage() {
    var obj = DM.store.exportObject();
    obj.kind = 'dongmo-package';
    obj.device = isPhone() ? '手机' : '电脑';
    return obj;
  }

  function packageName() {
    var d = new Date();
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    return '冬墨数据-' + U.todayStr() + '-' + hh + mm + '.json';
  }

  function downloadBlob(text, name) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1200);
  }

  /**
   * 导出数据包：手机上优先弹系统分享（直接发微信/文件传输助手），
   * 不支持分享就退回下载。
   */
  function doExport() {
    var json = JSON.stringify(buildPackage(), null, 2);
    var name = packageName();

    function done(msg) {
      DM.store.markExported();
      DM.ui.toast(msg || '数据包已导出');
    }

    var file = null;
    try { file = new File([json], name, { type: 'application/json' }); } catch (e) { file = null; }

    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: '冬墨数据', text: '冬墨数据包' }).then(function () {
        done('已发送');
      }).catch(function (err) {
        // 用户取消不算失败
        if (err && err.name === 'AbortError') { done('已取消'); return; }
        downloadBlob(json, name);
        done('已存到下载目录');
      });
      return;
    }

    downloadBlob(json, name);
    done('已存到下载目录');
  }

  /* ---------------- 导入数据包 ---------------- */

  function readFileInto(file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { DM.ui.toast('这个文件太大了，不像是冬墨数据包'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var obj = null;
      try { obj = JSON.parse(String(reader.result)); } catch (e) { obj = null; }
      openImportPreview(obj);
    };
    reader.onerror = function () { DM.ui.toast('读取文件失败'); };
    reader.readAsText(file, 'utf-8');
  }

  /** 选完文件后的预览：看清楚是谁、什么时候、多少条，再决定怎么进 */
  function openImportPreview(obj) {
    var err = DM.store.validateImport(obj);
    if (err) { DM.ui.toast(err); return; }

    var p = DM.store.importPreview(obj);
    var when = obj.exportedAt ? String(obj.exportedAt).slice(0, 16).replace('T', ' ') : '时间未知';
    var from = obj.device ? ' · 来自' + obj.device : '';

    var body = '<p class="modal__text">' +
      '导出时间：' + U.esc(when) + U.esc(from) + '</p>' +
      '<div class="impbox">' +
      '课程 ' + p.courses + ' 门 · 计划 ' + p.plans + ' 条 · 打卡 ' + p.logs + ' 次<br>' +
      '体重 ' + p.body + ' 条 · 拾念 ' + p.ideas + ' 条 · 考试 ' + p.exams + ' 场' +
      '</div>' +
      '<p class="modal__text dim" style="margin-top:10px">' +
      '「只补没有的」：只把这边缺的加进来，这边多出来的、改过的都不动。<br>' +
      '「整份替换」：用包里这份覆盖现在的全部内容（会先存一份快照）。</p>';

    var foot = '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>' +
      '<button class="btn" type="button" data-act="merge">只补没有的</button>' +
      '<button class="btn btn--primary" type="button" data-act="replace">整份替换</button>';

    var box = DM.ui.openModal({ title: '识别到数据包', body: body, footer: foot });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (e.target.closest('[data-act="merge"]')) { doMerge(obj); return; }
      if (e.target.closest('[data-act="replace"]')) { doReplace(obj); }
    });
  }

  /** 导入之后：如果云同步开着，顺手把这份推上去再刷新 */
  function afterImport(msg) {
    DM.ui.toast(msg);
    var go = function () { setTimeout(function () { location.reload(); }, 400); };
    if (DM.sync && DM.sync.ready()) DM.sync.push(true).then(go, go);
    else setTimeout(function () { location.reload(); }, 700);
  }

  function doReplace(obj) {
    try {
      DM.store.forceSnapshot();
      DM.store.applyAll(obj.data);
      DM.ui.closeModal();
      afterImport('已整份替换，正在刷新');
    } catch (e) {
      DM.ui.banner('导入失败：' + ((e && e.name) || e), { actionLabel: '导出当前数据', onAction: doExport });
    }
  }

  function doMerge(obj) {
    try {
      DM.store.forceSnapshot();
      var a = DM.store.mergeData(obj.data);
      var total = a.courses + a.plans + a.body + a.ideas + a.exams + a.logs + a.weekPlan;
      DM.ui.closeModal();
      if (!total) { DM.ui.toast('这边什么都不缺，没有要补的'); return; }
      afterImport('补进来 ' + total + ' 条（课程 ' + a.courses + ' · 计划 ' + a.plans +
        ' · 打卡 ' + a.logs + ' · 体重 ' + a.body + ' · 拾念 ' + a.ideas + ' · 考试 ' + a.exams + '）');
    } catch (e) {
      DM.ui.banner('导入失败：' + ((e && e.name) || e), { actionLabel: '导出当前数据', onAction: doExport });
    }
  }

  /** 导入面板：选文件（手机可用的主路），拖文件、粘贴当兜底 */
  function openImportPanel() {
    var body =
      '<input type="file" id="imp-file" accept=".json,application/json,text/plain" style="position:absolute;left:-9999px">' +
      '<p class="modal__text" style="margin-bottom:10px">' +
      '选一个冬墨数据包（.json）。手机从微信或文件管理器里选，电脑也可以用文件对话框。</p>' +
      '<div class="btnrow" style="margin-bottom:12px">' +
      '<button class="btn btn--primary" type="button" data-act="pick">选择文件</button>' +
      '</div>' +
      '<div class="dropzone" id="drop">把文件拖到这里（电脑）</div>' +
      '<details style="margin-top:14px">' +
      '<summary class="dim" style="cursor:pointer;font-size:12.5px">或者直接粘贴文本</summary>' +
      '<textarea class="textarea" id="paste" placeholder="把数据包内容粘贴到这里（以 { 开头）" ' +
      'style="min-height:110px;margin-top:8px;font-family:var(--mono);font-size:12px"></textarea>' +
      '<button class="btn btn--sm" type="button" data-act="go" style="margin-top:8px">用这段内容</button>' +
      '</details>';

    var box = DM.ui.openModal({
      title: '导入数据包',
      body: body,
      footer: '<button class="btn btn--ghost" type="button" data-act="cancel">取消</button>'
    });

    var fileEl = box.querySelector('#imp-file');
    var drop = box.querySelector('#drop');

    fileEl.addEventListener('change', function () {
      var f = fileEl.files && fileEl.files[0];
      if (!f) return;
      DM.ui.closeModal();
      readFileInto(f);
    });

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
      readFileInto(f);
    });

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="cancel"]')) { DM.ui.closeModal(); return; }
      if (e.target.closest('[data-act="pick"]')) { fileEl.click(); return; }
      if (!e.target.closest('[data-act="go"]')) return;

      var txt = String(box.querySelector('#paste').value || '').trim();
      if (!txt) { DM.ui.toast('先把数据包内容粘进来'); return; }
      var obj = null;
      try { obj = JSON.parse(txt); } catch (err) { obj = null; }
      DM.ui.closeModal();
      openImportPreview(obj);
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

  function syncCfg() {
    return (DM.sync && DM.sync._cfg) ? DM.sync._cfg() : {};
  }

  function syncStatus() {
    return DM.sync ? DM.sync.statusText() : '这个版本没有云同步';
  }

  /** 把表单里的口令写进同步配置（按钮和保存都用它） */
  function readSyncForm(box) {
    if (!DM.sync || !box) return '';
    var tEl = box.querySelector('#s-sync-token');
    var token = tEl ? String(tEl.value || '').trim() : '';
    if (token) DM.sync.configure({ token: token });
    return token;
  }
  /* ---------------- 主题 ---------------- */

  var THEME_LIST = [
    { key: 'paper', name: '纸墨', desc: '暖白纸感，默认', colors: ['#f4f1e8', '#6f8ca3', '#faf8f1'] },
    { key: 'yunxi', name: '云析', desc: '近白底、浅灰大圆角、深蓝', colors: ['#fafbfc', '#1f3a5f', '#f0f2f5'] },
    { key: 'celadon', name: '青瓷', desc: '淡青瓷底、青灰强调', colors: ['#eef3f0', '#4f7d6a', '#f8fbf9'] },
    { key: 'midnight', name: '夜航', desc: '深蓝夜、冷蓝强调（恒暗）', colors: ['#12161f', '#7aa2d6', '#1a202b'] },
    { key: 'amber', name: '暖阳', desc: '米黄暖底、琥珀强调', colors: ['#f7f1e3', '#a5702a', '#fffaf0'] }
  ];

  function themeName(key) {
    for (var i = 0; i < THEME_LIST.length; i++) {
      if (THEME_LIST[i].key === key) return THEME_LIST[i].name;
    }
    return '纸墨';
  }

  /** 设置 →「选择主题」→ 主题列表（第三层） */
  function openThemes() {
    var cur = DM.currentTheme ? DM.currentTheme() : 'paper';

    var rows = THEME_LIST.map(function (t) {
      var sw = t.colors.map(function (c) {
        return '<i style="background:' + c + '"></i>';
      }).join('');
      return '<button type="button" class="themecard' + (t.key === cur ? ' is-on' : '') +
        '" data-theme-key="' + t.key + '">' +
        '<span class="themecard__sw">' + sw + '</span>' +
        '<span class="themecard__main"><b>' + t.name + '</b>' +
        '<span class="dim">' + t.desc + '</span></span>' +
        (t.key === cur ? '<span class="themecard__on">使用中</span>' : '') +
        '</button>';
    }).join('');

    var box = DM.ui.openModal({
      title: '外观',
      body: '<p class="modal__text dim" style="margin-bottom:10px">点一套立刻生效，会自动记住。</p>' +
        '<div class="themelist">' + rows + '</div>',
      footer: '<button class="btn btn--ghost" type="button" data-act="close">关闭</button>'
    });

    box.addEventListener('click', function (e) {
      var card = e.target.closest('[data-theme-key]');
      if (!card) return;
      var key = card.dataset.themeKey;
      if (DM.applyTheme) DM.applyTheme(key);
      DM.ui.closeModal();
      DM.ui.toast('已换成' + themeName(key));
    });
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
      '<label class="field__label" for="s-rest">组间休息（秒）</label>' +
      '<input class="input" type="number" id="s-rest" min="0" max="600" value="' +
      U.esc(String(st.restSec == null ? 60 : st.restSec)) + '">' +
      '<p class="dim" style="font-size:12px;margin-top:4px">每做完一组歇多久，0 表示不歇；剩 5 秒会提示，再报数开始下一组</p>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">节次时间</span>' + slotInputs() +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">备份</span>' +
      '<p class="modal__text" style="margin-bottom:8px">' +
      '上次自动快照：' + lastSnapText() + '<br>上次导出：' + lastExportText() + '</p>' +
      '<div class="btnrow">' +
      '<button class="btn" type="button" data-act="export">' + icon('download') + '导出数据包</button>' +
      '<button class="btn" type="button" data-act="import-pick">' + icon('upload') + '导入数据包</button>' +
      '<button class="btn btn--ghost" type="button" data-act="snaps">快照</button>' +
      '</div>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">云同步</span>' +
      '<p class="modal__text" style="margin-bottom:8px">' +
      '填一串自己的口令，两端填一样的，数据就自动来回同步。' +
      '打开软件自动拉一次，改完 2 秒自动推上去。</p>' +
      '<div class="field"><label class="field__label" for="s-sync-token">口令</label>' +
      '<input class="input" id="s-sync-token" maxlength="64" autocomplete="off" ' +
      'value="' + U.esc(syncCfg().token || '') + '" placeholder="自己定一串，两端都填它（至少 12 位）"></div>' +
      '<div class="updrow">' +
      '<button class="btn btn--primary" type="button" data-act="sync-save">保存并开启</button>' +
      '<button class="btn btn--sm" type="button" data-act="sync-now">立即同步</button>' +
      '<button class="btn btn--ghost" type="button" data-act="sync-off">关闭</button>' +
      '</div>' +
      '<p class="dim" id="sync-status" style="font-size:12.5px;margin-top:6px">' + syncStatus() + '</p>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">外观</span>' +
      '<div class="updrow">' +
      '<button class="btn" type="button" data-act="open-themes">选择主题</button>' +
      '<span class="dim" id="theme-label" style="font-size:12.5px">当前：' +
      themeName(DM.currentTheme ? DM.currentTheme() : 'paper') + '</span>' +
      '</div>' +
      '<p class="dim" style="font-size:12px;margin-top:4px">纸墨 / 云析 / 青瓷 / 夜航 / 暖阳，点一套立刻生效</p>' +
      '</div>' +
      '<div class="field">' +
      '<span class="field__label">版本</span>' +
      '<p class="modal__text" style="margin-bottom:8px">冬墨 v' + VERSION +
      '（' + (DM.shell && DM.shell.isDesktop && DM.shell.isDesktop() ? '桌面版' : (DM.update && DM.update.isHosted() ? '线上版' : '本地版')) +
      '）· 数据只存在这台电脑的浏览器里</p>' +
      '<div class="updrow">' +
      '<button class="btn btn--sm" type="button" data-act="check-update">检查更新</button>' +
      '<span class="dim" id="upd-status" style="font-size:12.5px">' +
      (DM.update ? DM.update.statusText() : '') + '</span>' +
      '</div>' +
      '<div class="updrow" style="margin-top:8px">' +
      '<button class="btn btn--sm" type="button" data-act="toggle-channel">' +
      (DM.update && DM.update.channel() === 'test' ? '切换到稳定版' : '切换到测试版') + '</button>' +
      '<span class="dim" id="upd-channel" style="font-size:12.5px">当前：' +
      (DM.update && DM.update.channel() === 'test' ? '测试版' : '稳定版') + '</span>' +
      '</div>' +
      '</div>';

    var box = DM.ui.openModal({
      title: '设置',
      body: body,
      footer: '<button class="btn btn--primary" type="button" data-act="save">保存</button>'
    });

    box.addEventListener('click', function (e) {
      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      var act = actEl.dataset.act;

      if (act.indexOf('sync-') === 0) {
        if (!DM.sync) { DM.ui.toast('这个版本没有同步'); return; }
        var statusEl = box.querySelector('#sync-status');
        var setSt = function (s) { if (statusEl) statusEl.textContent = s; };

        if (act === 'sync-save') {
          var tk = String(box.querySelector('#s-sync-token').value || '').trim();
          if (tk.length < 12) { DM.ui.toast('口令至少 12 位'); return; }
          DM.sync.configure({ token: tk, on: true });
          setSt('正在连…');
          DM.sync.pull(true).then(function () { setSt(DM.sync.statusText()); });
          DM.ui.toast('云同步已开启，以后自动同步');
          return;
        }
        if (act === 'sync-now') {
          var tk2 = String(box.querySelector('#s-sync-token').value || '').trim();
          if (tk2.length < 12) { DM.ui.toast('先填口令'); return; }
          DM.sync.configure({ token: tk2, on: true });
          setSt('同步中…');
          DM.sync.syncNow(true).then(function () { setSt(DM.sync.statusText()); });
          return;
        }
        if (act === 'sync-off') {
          DM.sync.configure({ on: false });
          setSt(DM.sync.statusText());
          DM.ui.toast('云同步已关闭');
          return;
        }
      }
      if (act === 'open-themes') { openThemes(); return; }
      if (act === 'export') { doExport(); return; }
      if (act === 'import-pick') { openImportPanel(); return; }
      if (act === 'snaps') { openSnapshots(); return; }
      if (act === 'check-update') {
        if (!DM.update) { DM.ui.toast('这个版本没有更新检查'); return; }
        var statusEl = box.querySelector('#upd-status');
        if (statusEl) statusEl.textContent = '正在检查…';
        DM.update.check({ manual: true }).then(function () {
          if (statusEl) statusEl.textContent = DM.update.statusText();
        });
        return;
      }
      if (act === 'toggle-channel') {
        if (!DM.update) return;
        var next = DM.update.channel() === 'test' ? 'stable' : 'test';
        DM.update.setChannel(next);
        var chEl = box.querySelector('#upd-channel');
        if (chEl) chEl.textContent = '当前：' + (next === 'test' ? '测试版' : '稳定版');
        actEl.textContent = next === 'test' ? '切换到稳定版' : '切换到测试版';
        DM.ui.toast(next === 'test' ? '以后检查测试版' : '以后检查稳定版');
        return;
      }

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

      var restIn = box.querySelector('#s-rest');
      if (restIn) {
        var restSec = parseInt(restIn.value, 10);
        if (isFinite(restSec) && restSec >= 0 && restSec <= 600) st.restSec = restSec;
      }

      readSyncForm(box);
      DM.store.save('settings');
      DM.ui.closeModal();
      DM.renderCurrent();
      DM.ui.toast('设置已保存');
    });
  }

  DM.openSettings = openSettings;
  DM.exportBackup = doExport;
  DM.VERSION_TEXT = VERSION;
  DM.VERSION_CODE = versionCode(VERSION);
})(window);
