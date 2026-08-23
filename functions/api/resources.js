export async function onRequestGet(context) {
  const { env } = context;
  try {
    const { results } = await env.DB.prepare(
      'SELECT id, title, description, link FROM resources ORDER BY id DESC'
    ).all();
    return Response.json({ resources: results || [] });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
