/* 冬墨 · 开发用截图（CDP）
 *
 * headless 的 --window-size 会被浏览器最小宽度卡住（约 500px），截不出 390 宽的手机图。
 * 这里直接连 Edge 的调试端口，用 Emulation 把视口设成真实手机尺寸再截。
 *
 * 用法：
 *   node tools/dev-shot.js <url> <宽> <高> <输出文件> [mobile]
 *   例：node tools/dev-shot.js http://127.0.0.1:8788/index.html 390 844 build/shot.png 1
 *
 * 前提：已经有一个带 --remote-debugging-port=9222 的 Edge 在跑。
 */
'use strict';

const fs = require('fs');

const [, , url, wStr, hStr, out, mobileStr] = process.argv;
const width = parseInt(wStr, 10) || 390;
const height = parseInt(hStr, 10) || 844;
const mobile = mobileStr === '1' || mobileStr === 'true';
const PORT = 9222;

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
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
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
  if (!page) throw new Error('没有可用的 page target');

  const { ws, send } = await connect(page.webSocketDebuggerUrl);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile
  });

  await send('Page.navigate', { url });
  await sleep(2200);   // 等脚本跑完、首屏画出来

  const info = await send('Runtime.evaluate', {
    expression: 'JSON.stringify({' +
      'scrollW: document.documentElement.scrollWidth,' +
      'clientW: document.documentElement.clientWidth,' +
      'bodyW: document.body.getBoundingClientRect().width,' +
      'pageW: (function () { var p = document.querySelector(".page.is-active");' +
      '  return p ? Math.round(p.getBoundingClientRect().width) : 0; })(),' +
      'title: document.title' +
      '})',
    returnByValue: true
  });

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));

  console.log(out, 'viewport', width + 'x' + height, '|', info.result.value);
  ws.close();
})().catch((e) => {
  console.error('截图失败：', e.message);
  process.exit(1);
});
