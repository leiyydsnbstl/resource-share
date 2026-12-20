async function digestCode(email, code, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email + ":" + code));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost({ request, env }) {
  try {
    if (typeof env.AUTH_TOKEN_SECRET !== "string" || !env.AUTH_TOKEN_SECRET) {
      return Response.json({ error: "驗證服務尚未完成配置" }, { status: 503 });
    }
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!email || email.length > 254 || !/^\\d{6}$/.test(code)) {
      return Response.json({ error: "請輸入 6 位數驗證碼" }, { status: 400 });
    }

    const row = await env.DB.prepare(
      "SELECT code_hash, expires_at, attempts, verified_at FROM email_verifications WHERE email = ?"
    ).bind(email).first();
    const now = Math.floor(Date.now() / 1000);
    if (!row || Number(row.expires_at) < now || row.verified_at) {
      return Response.json({ error: "驗證碼不存在或已過期，請重新發送" }, { status: 400 });
    }
    if (Number(row.attempts) >= 5) {
      await env.DB.prepare("DELETE FROM email_verifications WHERE email = ?").bind(email).run();
      return Response.json({ error: "錯誤次數過多，請重新發送驗證碼" }, { status: 429 });
    }

    const candidate = await digestCode(email, code, env.AUTH_TOKEN_SECRET);
    if (candidate !== row.code_hash) {
      await env.DB.prepare("UPDATE email_verifications SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
      return Response.json({ error: "驗證碼錯誤" }, { status: 400 });
    }
    await env.DB.prepare("UPDATE email_verifications SET verified_at = ? WHERE email = ?").bind(now, email).run();
    return Response.json({ success: true, message: "郵箱驗證成功" });
  } catch (error) {
    console.error("[auth/verify-code] failed", { name: error?.name || "UnknownError" });
    return Response.json({ error: "驗證服務暫時無法使用" }, { status: 500 });
  }
}
