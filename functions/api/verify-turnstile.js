export async function onRequestPost({ request, env }) {
  if (!env.TURNSTILE_SECRET_KEY) {
    return Response.json({ success: false, error: "人機驗證服務尚未配置" }, { status: 503 });
  }

  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const resourceId = Number(body.resourceId);
    if (!token || token.length > 4096 || !Number.isSafeInteger(resourceId) || resourceId < 1) {
      return Response.json({ success: false, error: "驗證令牌或資源 ID 無效" }, { status: 400 });
    }

    const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token
      })
    });

    if (!verifyRes.ok) {
      return Response.json({ success: false, error: "人機驗證服務暫時無法使用" }, { status: 502 });
    }

    const outcome = await verifyRes.json();
    const requestHost = new URL(request.url).hostname;
    if (outcome.success && outcome.hostname === requestHost) {
      const resource = await env.DB.prepare(
        "SELECT link FROM resources WHERE id = ?"
      ).bind(resourceId).first();
      if (!resource) {
        return Response.json({ success: false, error: "資源不存在" }, { status: 404 });
      }
      return Response.json({ success: true, link: resource.link });
    }

    return Response.json({ success: false, error: "人機驗證失敗" }, { status: 403 });
  } catch {
    return Response.json({ success: false, error: "人機驗證服務暫時無法使用" }, { status: 500 });
  }
}
