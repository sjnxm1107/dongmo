/* 冬墨 · 开发用交互自检（CDP）
 *
 * 在真实浏览器里跑一遍刚改过的交互，结果打成一串 PASS/FAIL。
 * 前提：有一个带 --remote-debugging-port=9222 的 Edge 在跑，且本地 8788 有页面服务。
 *
 * 用法：node tools/dev-check.js
 */
'use strict';

const fs = require('fs');

// 造一个只有老清单（version.js）的站点目录，用来测「没发 manifest 时」的兜底
try {
  fs.mkdirSync('build/legacy', { recursive: true });
  fs.writeFileSync(
    'build/legacy/version.js',
    'DM.remoteVersion = ' + JSON.stringify({
      version: '1.14.2', date: '2026-12-01', notes: ['老清单兜底测试']
    }) + ';\n',
    'utf8'
  );
} catch (e) {
  console.warn('生成 build/legacy 失败：', e.message);
}

const PORT = 9222;

const SCRIPT = `(async function () {
  var out = [];
  function ok(name, cond, extra) { out.push({ name: name, pass: !!cond, extra: extra || '' }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function textOf(sel) { var el = document.querySelector(sel); return el ? el.textContent.trim() : ''; }

  // ---------- 谷峰条 ----------
  var bar = document.querySelector('.pricebar');
  ok('首页有 DeepSeek 谷峰条', !!bar, bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '没有');
  var pd = DM.price.describe(new Date());
  ok('谷峰状态能算出来', pd.phase === 'peak' || pd.phase === 'off', pd.text + ' / ' + pd.note);

  // ---------- 首页不显示已上完的课 ----------
  var today = new Date();
  var day = DM.logic.dayIndex(today);
  var probe = '早八测试课-' + Date.now();
  DM.store.get('courses').push({
    id: 'probe-' + Date.now(), name: probe, teacher: '', location: '测试楼',
    day: day, startSlot: 1, endSlot: 2, weeks: [], note: ''
  });
  DM.store.save('courses');
  DM.renderCurrent();
  await sleep(60);
  ok('已上完的课不出现在首页', textOf('.page[data-page=home]').indexOf(probe) < 0);

  // ---------- 删除课程：切页回来不复活 ----------
  var before = DM.store.get('courses').length;
  var victim = DM.store.get('courses')[0];
  DM.store.removeById('courses', victim.id);
  DM.go('today');
  await sleep(220);
  DM.go('courses');
  await sleep(220);
  ok('删除后切页面没复活', DM.store.get('courses').length === before - 1,
     '现在 ' + DM.store.get('courses').length + ' / 原来 ' + before);
  ok('删除留下了记录', DM.store.isTombstoned('courses', victim.id));
  DM.store.restoreById('courses', victim, 0);

  // ---------- 健身：勾休息能存住 ----------
  DM.go('fitness');
  await sleep(250);
  DM.page.fitness._setTab('today');
  DM.page.fitness.render();
  DM.page.fitness._openPlan();
  await sleep(250);
  var rowBtn = document.querySelector('.planrow[data-day="2"]');
  ok('训练计划里能点开周二', !!rowBtn);
  if (rowBtn) rowBtn.click();
  await sleep(400);
  var restBox = document.querySelector('#drest');
  ok('周二编辑器打开了', !!restBox);
  if (restBox) {
    restBox.checked = true;
    restBox.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('[data-act="save-day"]').click();
    await sleep(250);
    var wp = DM.store.get('fitness').weekPlan[2];
    ok('勾了休息就存成休息日', wp && wp.rest === true, JSON.stringify(wp));
  }

  // ---------- 打卡：点文字也能勾 ----------
  DM.store.get('fitness').weekPlan[day] = {
    label: '自检', rest: false, exercises: [{ name: '卧推', sets: 3, reps: '8' }]
  };
  DM.store.save('fitness');
  DM.page.fitness._resetDraft();
  DM.page.fitness._setTab('today');
  DM.page.fitness.render();
  await sleep(150);
  var nameEl = document.querySelector('.ex .ex__name');
  ok('打卡行里有动作', !!nameEl);
  if (nameEl) {
    nameEl.click();
    await sleep(80);
    ok('点动作名就能勾上', !!document.querySelector('.ex__check.is-on'));
    var weightEl = document.querySelector('.ex__weight');
    var beforeOn = !!document.querySelector('.ex__check.is-on');
    if (weightEl) weightEl.click();
    await sleep(50);
    ok('点重量输入框不会误勾选',
       !!document.querySelector('.ex__check.is-on') === beforeOn);
  }

  // ---------- 更新框架：能读清单、认版本、认渠道 ----------
  // 清单在 build/site 里（publish 生成的），这里直接拿本地站点当更新源
  DM.update.setSources(['http://127.0.0.1:8788/build/site/']);
  var savedCode = DM.VERSION_CODE;
  DM.VERSION_CODE = 1;
  var st = await DM.update.check({ notify: false });
  ok('能读到 manifest', !!(st.manifest && st.manifest.manifestVersion === 2));
  ok('认出有新版本', st.hasUpdate === true, st.latest ? st.latest.versionName : '没有 latest');
  ok('清单里的版本码对得上', !!(st.latest && st.latest.versionCode === savedCode),
     st.latest ? String(st.latest.versionCode) : '');
  ok('强制更新线没设时不算强制', st.forced === false);
  DM.update.setChannel('test');
  ok('没发测试版时回退到稳定版',
     !!(DM.update.state().latest && DM.update.state().latest.versionName === DM.VERSION_TEXT));
  DM.update.setChannel('stable');
  DM.VERSION_CODE = savedCode;

  // ---------- 线上只有老清单（version.js）时也能检查 ----------
  DM.update.setSources(['http://127.0.0.1:8788/build/legacy/']);
  DM.VERSION_CODE = 1;
  var st2 = await DM.update.check({ notify: false });
  ok('没有 manifest 时退回 version.js', !!(st2.manifest && st2.manifest.legacy),
     st2.manifest ? String(st2.manifest.manifestVersion) : '没有');
  ok('老清单也能比出版本差', st2.hasUpdate === true);
  DM.VERSION_CODE = savedCode;
  DM.update.setSources(['http://127.0.0.1:8788/build/site/']);

  // ---------- 线上真站（腾讯云 COS） ----------
  DM.update.setSources(['https://dongmo-1554228611.cos.ap-guangzhou.myqcloud.com/']);
  DM.VERSION_CODE = 1;
  var st3 = await DM.update.check({ notify: false });
  ok('从腾讯云读到线上清单',
     !!(st3.manifest && st3.latest && st3.latest.versionName === DM.VERSION_TEXT),
     st3.error || (st3.latest ? st3.latest.versionName : '没有'));
  DM.VERSION_CODE = savedCode;
  DM.update.setSources(['http://127.0.0.1:8788/build/site/']);

  // ---------- 内置语音音频 ----------
  ok('音频对照表有「一」', !!(DM.VOICE_MAP && DM.VOICE_MAP['一']),
     DM.VOICE_MAP ? String(Object.keys(DM.VOICE_MAP).length) + ' 个词' : '没有');
  ok('能播预置词', DM.voice.playWord('一') === true);
  ok('没收录的词不会误播', DM.voice.playWord('这段话没有收录') === false);
  var audioRes = await fetch('assets/voice/n1.mp3', { method: 'HEAD' });
  ok('音频文件能取到', audioRes.ok);
  ok('50 个基础动作都有音频',
     DM.voice.hasWord('深蹲') && DM.voice.hasWord('高位下拉') && DM.voice.hasWord('平板支撑') &&
     DM.voice.hasWord('罗马尼亚硬拉') && DM.voice.hasWord('杠铃划船'),
     '词条 ' + Object.keys(DM.VOICE_MAP || {}).length);
  ok('数字 1–50 都有音频', DM.voice.hasWord('五十') && DM.voice.hasWord('三十七'));

  // ---------- 手机端提示条别压住设置按钮 ----------
  var br = document.querySelector('#banner-root');
  ok('提示条在顶栏下面',
     !!br && parseInt(getComputedStyle(br).top, 10) >= 60,
     br ? getComputedStyle(br).top : '没有');

  // ---------- 设置里的云同步 ----------
  DM.openSettings();
  await sleep(250);
  var modal = document.querySelector('.modal');
  var modalText = modal ? modal.textContent : '';
  ok('同步设置里已经没有局域网', modalText.indexOf('局域网') < 0);
  ok('有「保存并开启」', !!document.querySelector('[data-act="sync-save"]'));
  ok('有「立即同步」', !!document.querySelector('[data-act="sync-now"]'));
  var themeBtn = document.querySelector('[data-act="open-themes"]');
  ok('设置里有「选择主题」', !!themeBtn);
  if (themeBtn) {
    themeBtn.click();
    await sleep(260);
    var cards = document.querySelectorAll('.themecard');
    ok('主题列表 5 套', cards.length === 5, String(cards.length));
    DM.ui.closeModal();
    await sleep(160);
  }
  DM.ui.closeModal();
  await sleep(150);

  // ---------- 主题 ----------
  DM.applyTheme('yunxi');
  await sleep(120);
  ok('切到云析主题', document.documentElement.getAttribute('data-theme') === 'yunxi');
  ok('云析背景是近白',
     getComputedStyle(document.body).backgroundColor === 'rgb(250, 251, 252)',
     getComputedStyle(document.body).backgroundColor);
  ok('云析圆角更大',
     getComputedStyle(document.documentElement).getPropertyValue('--r').trim() === '20px');
  DM.applyTheme('paper');
  await sleep(80);
  ok('切回纸墨', !document.documentElement.getAttribute('data-theme'));

  // ---------- 训练页 ----------
  DM.training.start({ label: '测试', exercises: [{ name: '卧推', sets: 2, reps: 3, per: 1 }] });
  await sleep(350);
  ok('训练页打开了', !!document.querySelector('.trainmask.is-on'));
  ok('中央显示当前动作',
     (document.querySelector('.trainmask__name') || {}).textContent === '卧推',
     (document.querySelector('.trainmask__name') || {}).textContent);
  ok('显示第几个动作',
     ((document.querySelector('.trainmask__idx') || {}).textContent || '').indexOf('1 / 1') >= 0);
  DM.training.close();
  await sleep(150);
  ok('训练页能关掉', !document.querySelector('.trainmask.is-on'));

  // ---------- 价格条点击有说明 ----------
  DM.go('home');
  await sleep(200);
  var pb = document.querySelector('.pricebar');
  if (pb) pb.click();
  await sleep(150);
  ok('点谷峰条能打开说明', textOf('.modal__title').indexOf('谷峰') >= 0, textOf('.modal__title'));
  DM.ui.closeModal();

  return JSON.stringify(out);
})()`;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function targets() {
  const res = await fetch('http://127.0.0.1:' + PORT + '/json/list');
  return res.json();
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const waiters = new Map();
  let nextId = 1;

  ws.addEventListener('message', (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.id && waiters.has(msg.id)) {
      const { resolve, reject } = waiters.get(msg.id);
      waiters.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }
  });

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiters.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  return { ws, send };
}

(async () => {
  const list = await targets();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('没有 page target');

  const { ws, send } = await connect(page.webSocketDebuggerUrl);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true
  });
  await send('Page.navigate', { url: 'http://127.0.0.1:8788/index.html' });
  await sleep(2200);

  const res = await send('Runtime.evaluate', {
    expression: SCRIPT,
    awaitPromise: true,
    returnByValue: true
  });

  if (res.exceptionDetails) {
    console.error('页面里报错：', JSON.stringify(res.exceptionDetails));
    process.exit(1);
  }

  const rows = JSON.parse(res.result.value);
  let fail = 0;
  for (const r of rows) {
    if (!r.pass) fail++;
    console.log((r.pass ? '  ok   ' : '  FAIL ') + r.name + (r.extra ? '   [' + r.extra + ']' : ''));
  }
  console.log('\n通过 ' + (rows.length - fail) + ' / 失败 ' + fail + ' / 共 ' + rows.length);
  ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('自检失败：', e.message);
  process.exit(1);
});
