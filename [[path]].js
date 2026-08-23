// Cloudflare Pages Functions - 资源分享站 API
// 路由: /api/* 都会进入这里

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // CORS 预检
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Credentials': 'true'
      }
    });
  }

  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Credentials': 'true'
    }
  });

  // ========== 工具函数 ==========

  // 认证
  let user = null;
  const cookie = request.headers.get('Cookie') || '';
  const tokenMatch = cookie.match(/token=([^;]+)/);
  if (tokenMatch) {
    try {
      const payload = JSON.parse(atob(tokenMatch[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!payload.exp || payload.exp > Math.floor(Date.now() / 1000)) {
        user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
      }
    } catch (e) {}
  }

  // Turnstile 验证
  async function verifyTurnstile(token) {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET_KEY);
    form.append('response', token);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: form
    });
    return (await res.json()).success;
  }

  // 密码哈希
  async function hashPassword(password, salt) {
    const enc = new TextEncoder();
    const s = salt ? Uint8Array.from(atob(salt), c => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const h = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: s, iterations: 100000, hash: 'SHA-256' }, key, 256);
    const hex = Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
    return { hash: hex, salt: btoa(String.fromCharCode(...s)) };
  }

  async function verifyPassword(password, storedHash, salt) {
    const r = await hashPassword(password, salt);
    return r.hash === storedHash;
  }

  // JWT
  async function signJWT(payload) {
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const body = btoa(JSON.stringify(payload)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const sig = await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(header + '.' + body));
    const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return header + '.' + body + '.' + sigB64;
  }

  // ========== API 路由 ==========

  // 获取资源列表
  if (path === '/api/resources' && method === 'GET') {
    const cat = url.searchParams.get('category');
    let stmt = env.DB.prepare('SELECT * FROM resources ORDER BY created_at DESC');
    if (cat) stmt = env.DB.prepare('SELECT * FROM resources WHERE category = ? ORDER BY created_at DESC').bind(cat);
    const { results } = await stmt.all();
    return json({ success: true, data: results });
  }

  // 获取分类
  if (path === '/api/categories' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT DISTINCT category FROM resources WHERE category IS NOT NULL AND category != "" ORDER BY category').all();
    return json({ success: true, data: results.map(r => r.category) });
  }

  // 创建资源（仅管理员）
  if (path === '/api/resources' && method === 'POST') {
    if (!user || !user.is_admin) return json({ success: false, message: '无权限' }, 403);
    const body = await request.json();
    if (!body.title || !body.link) return json({ success: false, message: '标题和链接必填' }, 400);
    const r = await env.DB.prepare('INSERT INTO resources (title, description, link, category) VALUES (?, ?, ?, ?)')
      .bind(body.title, body.description || '', body.link, body.category || '其他').run();
    return json({ success: true, data: { id: r.meta.last_row_id } });
  }

  // 更新资源
  if (path.match(/^\/api\/resources\/\d+$/) && method === 'PUT') {
    if (!user || !user.is_admin) return json({ success: false, message: '无权限' }, 403);
    const id = path.split('/').pop();
    const body = await request.json();
    await env.DB.prepare('UPDATE resources SET title = ?, description = ?, link = ?, category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(body.title, body.description || '', body.link, body.category || '其他', id).run();
    return json({ success: true });
  }

  // 删除资源
  if (path.match(/^\/api\/resources\/\d+$/) && method === 'DELETE') {
    if (!user || !user.is_admin) return json({ success: false, message: '无权限' }, 403);
    const id = path.split('/').pop();
    await env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(id).run();
    return json({ success: true });
  }

  // 下载验证
  if (path === '/api/verify-download' && method === 'POST') {
    const body = await request.json();
    const resourceId = body.resourceId;

    if (user) {
      await env.DB.prepare('UPDATE resources SET download_count = download_count + 1 WHERE id = ?').bind(resourceId).run();
      const r = await env.DB.prepare('SELECT link FROM resources WHERE id = ?').bind(resourceId).first();
      return json({ success: true, link: r.link });
    }

    if (!body.turnstileToken) return json({ success: false, message: '需要人机验证' }, 400);
    const ok = await verifyTurnstile(body.turnstileToken);
    if (!ok) return json({ success: false, message: '验证失败' }, 400);

    await env.DB.prepare('UPDATE resources SET download_count = download_count + 1 WHERE id = ?').bind(resourceId).run();
    const r = await env.DB.prepare('SELECT link FROM resources WHERE id = ?').bind(resourceId).first();
    return json({ success: true, link: r.link });
  }

  // 注册
  if (path === '/api/auth/register' && method === 'POST') {
    const body = await request.json();
    if (!body.email || !body.password || body.password.length < 6) {
      return json({ success: false, message: '邮箱必填，密码至少6位' }, 400);
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(body.email).first();
    if (existing) return json({ success: false, message: '邮箱已被注册' }, 400);

    const isAdmin = body.email === env.ADMIN_EMAIL ? 1 : 0;
    const { hash, salt } = await hashPassword(body.password);
    const result = await env.DB.prepare('INSERT INTO users (email, password_hash, is_admin) VALUES (?, ?, ?)')
      .bind(body.email, hash + ':' + salt, isAdmin).run();

    const token = await signJWT({ userId: result.meta.last_row_id, email: body.email, exp: Math.floor(Date.now() / 1000) + 86400 * 30 });
    const res = json({ success: true, token, isAdmin: isAdmin === 1 });
    res.headers.set('Set-Cookie', `token=${token}; HttpOnly; Secure; SameSite=Strict; Max-Age=${86400 * 30}; Path=/`);
    return res;
  }

  // 登录
  if (path === '/api/auth/login' && method === 'POST') {
    const body = await request.json();
    const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(body.email).first();
    if (!u) return json({ success: false, message: '邮箱或密码错误' }, 401);

    const [storedHash, salt] = u.password_hash.split(':');
    const valid = await verifyPassword(body.password, storedHash, salt);
    if (!valid) return json({ success: false, message: '邮箱或密码错误' }, 401);

    const token = await signJWT({ userId: u.id, email: u.email, exp: Math.floor(Date.now() / 1000) + 86400 * 30 });
    const res = json({ success: true, token, user: { id: u.id, email: u.email, isAdmin: u.is_admin === 1 } });
    res.headers.set('Set-Cookie', `token=${token}; HttpOnly; Secure; SameSite=Strict; Max-Age=${86400 * 30}; Path=/`);
    return res;
  }

  // 登出
  if (path === '/api/auth/logout' && method === 'POST') {
    const res = json({ success: true });
    res.headers.set('Set-Cookie', 'token=; HttpOnly; Secure; SameSite=Strict; Max-Age=0; Path=/');
    return res;
  }

  // 获取当前用户
  if (path === '/api/auth/me' && method === 'GET') {
    if (!user) return json({ success: false, message: '未登录' }, 401);
    return json({ success: true, user: { id: user.id, email: user.email, isAdmin: user.is_admin === 1 } });
  }

  return json({ success: false, message: '接口不存在' }, 404);
}
