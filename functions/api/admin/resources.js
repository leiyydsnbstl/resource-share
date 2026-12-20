import { verifyAuthToken } from "../../_shared/auth.js";

async function getAdminUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([^\s]+)$/);
  if (!match || !env.AUTH_TOKEN_SECRET) return null;

  const tokenData = await verifyAuthToken(match[1], env.AUTH_TOKEN_SECRET);
  if (!tokenData) return null;

  return env.DB.prepare(
    "SELECT id, email, is_admin FROM users WHERE id = ?"
  ).bind(tokenData.id).first();
}

function validResourceInput(body) {
  if (!body || typeof body.title !== "string" || typeof body.link !== "string") return false;
  const title = body.title.trim();
  const description = typeof body.description === "string" ? body.description : "";
  if (!title || title.length > 180 || description.length > 2000 || body.link.length > 2048) return false;
  try {
    const url = new URL(body.link);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export async function onRequestGet({ request, env }) {
  try {
    const user = await getAdminUser(request, env);
    if (!user || Number(user.is_admin) !== 1) {
      return Response.json({ error: "無權限" }, { status: 403 });
    }
    const { results } = await env.DB.prepare(
      "SELECT id, title, description, link, created_at FROM resources ORDER BY id DESC"
    ).all();
    return Response.json({ resources: results || [] });
  } catch {
    return Response.json({ error: "資源加載失敗" }, { status: 500 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const user = await getAdminUser(request, env);
    if (!user || Number(user.is_admin) !== 1) {
      return Response.json({ error: "無權限" }, { status: 403 });
    }

    const body = await request.json();
    if (!validResourceInput(body)) {
      return Response.json({ error: "請檢查標題、描述和 HTTP(S) 鏈接" }, { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO resources (title, description, link) VALUES (?, ?, ?)"
    ).bind(body.title.trim(), (typeof body.description === "string" ? body.description.trim() : ""), body.link.trim()).run();

    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "資源操作失敗" }, { status: 500 });
  }
}

export async function onRequestPut({ request, env }) {
  try {
    const user = await getAdminUser(request, env);
    if (!user || Number(user.is_admin) !== 1) {
      return Response.json({ error: "無權限" }, { status: 403 });
    }

    const id = new URL(request.url).searchParams.get("id");
    if (!/^\\d+$/.test(id || "")) {
      return Response.json({ error: "資源 ID 無效" }, { status: 400 });
    }

    const body = await request.json();
    if (!validResourceInput(body)) {
      return Response.json({ error: "請檢查標題、描述和 HTTP(S) 鏈接" }, { status: 400 });
    }

    const result = await env.DB.prepare(
      "UPDATE resources SET title = ?, description = ?, link = ? WHERE id = ?"
    ).bind(
      body.title.trim(),
      typeof body.description === "string" ? body.description.trim() : "",
      body.link.trim(),
      Number(id)
    ).run();

    if (!result.meta || result.meta.changes === 0) {
      return Response.json({ error: "找不到資源" }, { status: 404 });
    }
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "資源操作失敗" }, { status: 500 });
  }
}

export async function onRequestDelete({ request, env }) {
  try {
    const user = await getAdminUser(request, env);
    if (!user || Number(user.is_admin) !== 1) {
      return Response.json({ error: "無權限" }, { status: 403 });
    }

    const id = new URL(request.url).searchParams.get("id");
    if (!/^\d+$/.test(id || "")) {
      return Response.json({ error: "資源 ID 無效" }, { status: 400 });
    }

    await env.DB.prepare("DELETE FROM resources WHERE id = ?").bind(Number(id)).run();
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "資源操作失敗" }, { status: 500 });
  }
}
