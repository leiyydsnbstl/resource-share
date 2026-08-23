export async function onRequestGet(context) {
  const { env } = context;

  const { results } = await env.DB.prepare(
    'SELECT id, title, description, link FROM resources ORDER BY id DESC'
  ).all();

  return Response.json({ resources: results || [] });
}
