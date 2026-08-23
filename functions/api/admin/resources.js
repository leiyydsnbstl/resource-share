function verifyToken(authHeader) {
  if (!authHeader) return null;
  try {
    const token = authHeader.replace('Bearer ', '');
    const data = JSON.parse(atob(token));
    if (data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const auth = request.headers.get('Authorization');
  const user = verifyToken(auth);

  if (!user || !user.is_admin) {
    return Response.json({ error: '无权限' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { title, description, link } = body;

    if (!title || !link) {
      return Response.json({ error: '标题和链接必填' }, { status: 400 });
    }

    await env.DB.prepare(
      'INSERT INTO resources (title, description, link) VALUES (?, ?, ?)'
    ).bind(title, description || '', link).run();

    return Response.json({ success: true });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export async function onRequestDelete(context) {
  const { request, env } = context;

  const auth = request.headers.get('Authorization');
  const user = verifyToken(auth);

  if (!user || !user.is_admin) {
    return Response.json({ error: '无权限' }, { status: 403 });
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    await env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(id).run();
    return Response.json({ success: true });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

