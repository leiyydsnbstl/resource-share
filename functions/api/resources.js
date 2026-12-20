import { verifyAuthToken } from "../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, title, description, link FROM resources ORDER BY id DESC"
    ).all();

    const authorization = request.headers.get("Authorization") || "";
    const match = authorization.match(/^Bearer ([^\\s]+)$/);
    let authenticated = false;

    if (match && env.AUTH_TOKEN_SECRET) {
      const tokenData = await verifyAuthToken(match[1], env.AUTH_TOKEN_SECRET);
      if (tokenData) {
        const user = await env.DB.prepare("SELECT id FROM users WHERE id = ?")
          .bind(tokenData.id).first();
        authenticated = Boolean(user);
      }
    }

    const resources = (results || []).map(resource => {
      const item = {
        id: resource.id,
        title: resource.title,
        description: resource.description
      };
      if (authenticated) item.link = resource.link;
      return item;
    });

    return Response.json({ resources });
  } catch {
    return Response.json({ error: "資源加載失敗" }, { status: 500 });
  }
}
