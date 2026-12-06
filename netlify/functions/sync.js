/* 冬墨 · 云同步端点（Netlify Function，经典 handler 写法）
 *
 * GET  /  → 取回这份数据（没有就 404）
 * PUT  /  → 整份覆盖写入
 *
 * 身份：请求头 Authorization: Bearer <口令>；服务端只用口令算存储 key，不存明文。
 *      知道口令的人就能读写这一份，所以口令要长、别外传。
 * 存储：Netlify Blobs（强一致），key = sha256(口令)。
 */
const crypto = require('crypto');
const { getStore } = require('@netlify/blobs');

const MAX_BYTES = 900 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store'
};

function reply(statusCode, obj) {
  return {
    statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(obj)
  };
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

    const raw = event.headers.authorization || event.headers.Authorization || '';
    const token = String(raw).replace(/^Bearer\s+/i, '').trim();
    if (token.length < 12) return reply(401, { error: '口令太短' });

    const key = crypto.createHash('sha256').update(token).digest('hex');
    // 手动部署（zip/CLI）不走构建环境，Blobs 不会自动配置，得手动喂 siteID + token。
    // SITE_ID / NETLIFY_FUNCTIONS_TOKEN 都是运行时自带的，不需要外挂密钥。
    const store = getStore({
      name: 'dongmo-sync',
      consistency: 'strong',
      siteID: process.env.SITE_ID,
      token: process.env.DONGMO_NF_TOKEN || process.env.NETLIFY_FUNCTIONS_TOKEN
    });

    if (event.httpMethod === 'GET') {
      const data = await store.get(key, { type: 'json' });
      if (!data) return reply(404, { error: '还没有数据' });
      return reply(200, data);
    }

    if (event.httpMethod === 'PUT') {
      const body = event.body || '';
      if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) return reply(413, { error: '数据太大' });

      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        return reply(400, { error: '不是合法 JSON' });
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.data) return reply(400, { error: '缺 data' });

      const savedAt = new Date().toISOString();
      await store.setJSON(key, Object.assign({}, parsed, { savedAt }));
      return reply(200, { ok: true, savedAt });
    }

    return reply(405, { error: '方法不支持' });
  } catch (e) {
    return reply(500, { error: String((e && e.message) || e) });
  }
};
