// ========== 修改这里：填你的管理员邮箱 ==========
const ADMIN_EMAIL = 'jiangjuting@gmail.com';

async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password || password.length < 6) {
      return Response.json({ error: '邮箱或密码无效（密码至少6位）' }, { status: 400 });
    }

    const passwordHash = await hashPassword(password);
    const isAdmin = email === ADMIN_EMAIL ? 1 : 0;

    await env.DB.prepare(
      'INSERT INTO users (email, password_hash, is_admin) VALUES (?, ?, ?)'
    ).bind(email, passwordHash, isAdmin).run();

    return Response.json({ success: true, message: '注册成功' });
  } catch (e) {
    if (e.message && e.message.includes('UNIQUE')) {
      return Response.json({ error: '邮箱已存在' }, { status: 409 });
    }
    return Response.json({ error: e.message }, { status: 500 });
  }
}
