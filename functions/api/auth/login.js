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

    const user = await env.DB.prepare(
      'SELECT * FROM users WHERE email = ?'
    ).bind(email).first();

    if (!user) {
      return Response.json({ error: '用戶不存在' }, { status: 404 });
    }

    const hash = await hashPassword(password);
    if (hash !== user.password_hash) {
      return Response.json({ error: '密碼錯誤' }, { status: 401 });
    }

    const tokenData = { 
      id: user.id, 
      email: user.email, 
      is_admin: user.is_admin, 
      exp: Date.now() + 30*24*60*60*1000 
    };
    const token = btoa(JSON.stringify(tokenData));

    return Response.json({ 
      success: true, 
      token, 
      email: user.email, 
      is_admin: user.is_admin 
    });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
