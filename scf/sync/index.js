/* 冬墨 · 云同步端点（腾讯云 SCF，走 API 网关）
 *
 * GET  /sync  → 取回这份数据（没有就 404）
 * PUT  /sync  → 整份覆盖写入
 *
 * 身份：请求头 Authorization: Bearer <口令>，服务端只存 sha256(口令) 当对象名。
 * 存储：同账号 COS 桶，对象 key = sync/<sha256>.json。
 *
 * 不引第三方依赖：COS 签名用 Node 自带的 crypto 算，请求用全局 fetch。
 */

const crypto = require('crypto');

const MAX_BYTES = 900 * 1024;

function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store'
  };
}

function reply(status, obj) {
  return {
    isBase64Encoded: false,
    statusCode: status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors()),
    body: JSON.stringify(obj)
  };
}

/** COS 的 XML API 签名（只签 host 头） */
function cosAuth(method, pathname) {
  const secretId = process.env.SECRET_ID;
  const secretKey = process.env.SECRET_KEY;
  const host = process.env.COS_HOST;

  const now = Math.floor(Date.now() / 1000);
  const keyTime = (now - 60) + ';' + (now + 900);

  const signKey = crypto.createHmac('sha1', secretKey).update(keyTime).digest('hex');
  const httpString = method.toLowerCase() + '\n' + pathname + '\n\nhost=' + host + '\n';
  const sha1 = crypto.createHash('sha1').update(httpString).digest('hex');
  const stringToSign = 'sha1\n' + keyTime + '\n' + sha1 + '\n';
  const signature = crypto.createHmac('sha1', signKey).update(stringToSign).digest('hex');

  return 'q-sign-algorithm=sha1&q-ak=' + secretId +
    '&q-sign-time=' + keyTime + '&q-key-time=' + keyTime +
    '&q-header-list=host&q-url-param-list=&q-signature=' + signature;
}

function cosUrl(pathname) {
  return 'https://' + process.env.COS_HOST + pathname;
}

async function cosGet(pathname) {
  const res = await fetch(cosUrl(pathname), {
    method: 'GET',
    headers: { Authorization: cosAuth('get', pathname) }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('COS GET ' + res.status);
  return res.text();
}

async function cosPut(pathname, body) {
  const res = await fetch(cosUrl(pathname), {
    method: 'PUT',
    headers: {
      Authorization: cosAuth('put', pathname),
      'Content-Type': 'application/json; charset=utf-8'
    },
    body: body
  });
  if (!res.ok) throw new Error('COS PUT ' + res.status);
}

exports.main_handler = async function (event) {
  try {
    const method = String(event.httpMethod || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      return { isBase64Encoded: false, statusCode: 204, headers: cors(), body: '' };
    }

    const headers = event.headers || {};
    let raw = headers.authorization || headers.Authorization || '';
    // API 网关有的版本会把 header 名改成小写、有的原样
    if (!raw) {
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'authorization') { raw = headers[k]; break; }
      }
    }

    const token = String(raw).replace(/^Bearer\s+/i, '').trim();
    if (token.length < 12) return reply(401, { error: '口令太短' });

    const key = 'sync/' + crypto.createHash('sha256').update(token).digest('hex') + '.json';

    if (method === 'GET') {
      const text = await cosGet('/' + process.env.BUCKET + '/' + key);
      if (!text) return reply(404, { error: '还没有数据' });
      // 原样吐出去，别再解析一遍
      return {
        isBase64Encoded: false,
        statusCode: 200,
        headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors()),
        body: text
      };
    }

    if (method === 'PUT') {
      let body = event.body || '';
      if (event.isBase64Encoded) {
        body = Buffer.from(body, 'base64').toString('utf8');
      }
      if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) {
        return reply(413, { error: '数据太大' });
      }

      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        return reply(400, { error: '不是合法 JSON' });
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.data) {
        return reply(400, { error: '缺 data' });
      }

      const savedAt = new Date().toISOString();
      const out = JSON.stringify(Object.assign({}, parsed, { savedAt }));
      await cosPut('/' + process.env.BUCKET + '/' + key, out);
      return reply(200, { ok: true, savedAt: savedAt });
    }

    return reply(405, { error: '方法不支持' });
  } catch (e) {
    console.error('sync 出错', e);
    return reply(500, { error: String((e && e.message) || e) });
  }
};
