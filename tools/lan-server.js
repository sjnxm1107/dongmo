/* 冬墨 · 局域网同步服务
 *
 * 作用：把冬墨这本程序放在网上（只在同一个 WiFi 里），顺便提供一个读写数据的接口。
 *   手机浏览器打开  http://<这台电脑的 IP>:8899
 *   数据接口        /api/data   （GET 取 / PUT 存）
 *
 * 数据存在用户目录，不放在站点目录里，免得被当成静态文件公开。
 *
 * 用法： node tools/lan-server.js [要托管的目录] [端口]
 *   不传参数时，默认托管「冬墨-运行」，端口 8899。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '运行'));
const PORT = parseInt(process.argv[3] || '8899', 10);
const DATA_FILE = path.join(os.homedir(), '.dongmo-lan.json');
const MAX_BYTES = 4 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
};

function lanIPs() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

function send(res, status, headers, body) {
  res.writeHead(status, Object.assign({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store'
  }, headers));
  res.end(body);
}

function json(res, status, obj) {
  send(res, status, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(obj));
}

/* ---------------- 数据读写 ---------------- */

function readData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function writeData(obj) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
  fs.renameSync(tmp, DATA_FILE);   // 原子替换，写一半断电也不会坏
}

/* ---------------- 静态文件 ---------------- */

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';

  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) return send(res, 403, {}, 'forbidden');
  if (rel === '/index.html' && !fs.existsSync(full)) return send(res, 404, {}, 'no index.html');

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, '找不到这个文件');
    const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  });
}

/* ---------------- 服务 ---------------- */

const server = http.createServer((req, res) => {
  const u = req.url || '/';

  if (req.method === 'OPTIONS') return send(res, 204, {}, '');

  if (u.startsWith('/api/ping')) {
    return json(res, 200, { ok: true, app: '冬墨局域网同步', root: ROOT });
  }

  // 调试用：页面上报一段日志，追加到 ~/.dongmo-lan.log
  if (u.startsWith('/api/log')) {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      try { fs.appendFileSync(path.join(os.homedir(), '.dongmo-lan.log'), b + '\n', 'utf8'); } catch (e) {}
      json(res, 200, { ok: true });
    });
    return;
  }
  if (u.startsWith('/api/data')) {
    if (req.method === 'GET') {
      const d = readData();
      if (!d) return json(res, 404, { error: '还没有数据' });
      return json(res, 200, d);
    }
    if (req.method === 'PUT') {
      let body = '';
      let tooBig = false;
      req.on('data', (chunk) => {
        if (tooBig) return;
        body += chunk;
        if (body.length > MAX_BYTES) { tooBig = true; }
      });
      req.on('end', () => {
        if (tooBig) return json(res, 413, { error: '数据太大' });
        let obj;
        try { obj = JSON.parse(body); } catch (e) { return json(res, 400, { error: '不是合法 JSON' }); }
        if (!obj || !obj.data) return json(res, 400, { error: '缺 data' });
        obj.savedAt = new Date().toISOString();
        try {
          writeData(obj);
          console.log('  [同步] 收到一份数据 ' + new Date().toLocaleTimeString() +
            '（' + Math.round(body.length / 1024) + ' KB）');
          json(res, 200, { ok: true, savedAt: obj.savedAt });
        } catch (e) {
          json(res, 500, { error: '写不进去：' + e.message });
        }
      });
      return;
    }
    return json(res, 405, { error: '方法不支持' });
  }

  return serveStatic(req, res, u);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('\n端口 ' + PORT + ' 被占用了。换个端口：node tools/lan-server.js "' + ROOT + '" 8899');
  } else {
    console.error('服务起不来：' + e.message);
  }
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanIPs();
  console.log('');
  console.log('  冬墨 · 局域网同步已启动');
  console.log('  托管目录：' + ROOT);
  console.log('  数据文件：' + DATA_FILE);
  console.log('');
  console.log('  这台电脑：http://localhost:' + PORT);
  if (ips.length) {
    ips.forEach((ip) => console.log('  手机打开：http://' + ip + ':' + PORT));
    console.log('');
    console.log('  手机和电脑要连同一个 WiFi；手机那边打开上面那个地址，');
    console.log('  设置 → 局域网同步 → 点「开启」就行。');
  } else {
    console.log('  （没找到局域网地址，手机可能连不上；检查一下 WiFi）');
  }
  console.log('');
  console.log('  关掉这个窗口=停止同步。');
  console.log('');
});
