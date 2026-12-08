/* 冬墨 · 云同步端点（Cloudflare Pages Functions）
 *
 * GET  /api/data  → 取回这份数据（没有就 404）
 * PUT  /api/data  → 整份覆盖写入
 *
 * 身份：请求头 Authorization: Bearer <口令>；服务端只用口令算存储 key，不存明文。
 * 存储：Workers KV（binding = SYNC），key = sha256(口令)。
 *
 * 和 Netlify 那版逻辑一一对应，换平台只是换存储 API。
 */

const MAX_BYTES = 900 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store'
};

function reply(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)
  });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response('', { status: 204, headers: CORS });
  }

  try {
    if (!env || !env.SYNC) {
      return reply(500, { error: '服务端没绑定 KV（SYNC）' });
    }

    const raw = request.headers.get('authorization') || '';
    const token = String(raw).replace(/^Bearer\s+/i, '').trim();
    if (token.length < 12) return reply(401, { error: '口令太短' });

    const key = await sha256Hex(token);

    if (request.method === 'GET') {
      const data = await env.SYNC.get(key, 'json');
      if (!data) return reply(404, { error: '还没有数据' });
      return reply(200, data);
    }

    if (request.method === 'PUT') {
      const body = await request.text();
      if (new TextEncoder().encode(body).length > MAX_BYTES) {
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
      await env.SYNC.put(key, JSON.stringify(Object.assign({}, parsed, { savedAt })));
      return reply(200, { ok: true, savedAt });
    }

    return reply(405, { error: '方法不支持' });
  } catch (e) {
    return reply(500, { error: String((e && e.message) || e) });
  }
}
