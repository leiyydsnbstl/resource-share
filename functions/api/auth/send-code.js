const SITE_KEY = "a23c5554-afd4-4280-b90c-cfbcd61ccaec";
const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

async function verifyHCaptcha(token, request, secret) {
  if (typeof token !== "string" || !token || token.length > 4096) return false;
  const form = new URLSearchParams({ secret, response: token, sitekey: SITE_KEY });
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.set("remoteip", ip);
  const response = await fetch("https://api.hcaptcha.com/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.success === true;
}

async function digestCode(email, code, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email + ":" + code));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost({ request, env }) {
  try {
    const emailConfig = [env.RESEND_API_KEY, env.RESEND_FROM_EMAIL, env.AUTH_TOKEN_SECRET, env.HCAPTCHA_SECRET];
    if (emailConfig.some(value => typeof value !== "string" || !value)) {
      return Response.json({ error: "郵件或安全驗證尚未完成配置" }, { status: 503 });
    }

    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return Response.json({ error: "請輸入有效的電子郵件地址" }, { status: 400 });
    }

    const captchaOk = await verifyHCaptcha(body.hcaptchaToken, request, env.HCAPTCHA_SECRET);
    if (!captchaOk) return Response.json({ error: "請先完成 hCaptcha 驗證" }, { status: 403 });

    const now = Math.floor(Date.now() / 1000);
    const existing = await env.DB.prepare(
      "SELECT resend_after FROM email_verifications WHERE email = ?"
    ).bind(email).first();
    if (existing && Number(existing.resend_after) > now) {
      return Response.json({ error: "請稍候再重新發送驗證碼", retryAfter: Number(existing.resend_after) - now }, { status: 429 });
    }

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    const codeHash = await digestCode(email, code, env.AUTH_TOKEN_SECRET);
    const expiresAt = now + 600;
    await env.DB.prepare(
      "INSERT INTO email_verifications (email, code_hash, expires_at, attempts, resend_after, verified_at) VALUES (?, ?, ?, 0, ?, NULL) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, resend_after = excluded.resend_after, verified_at = NULL"
    ).bind(email, codeHash, expiresAt, now + 60).run();

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: [email],
        subject: "資源分享站註冊驗證碼",
        text: "你的註冊驗證碼是：" + code + "\\n驗證碼 10 分鐘內有效。如非本人操作，請忽略此郵件。",
        html: "<p>你的註冊驗證碼是：</p><p style=\"font-size:28px;font-weight:700;letter-spacing:6px\">" + code + "</p><p>驗證碼 10 分鐘內有效。如非本人操作，請忽略此郵件。</p>"
      })
    });
    if (!response.ok) {
      await env.DB.prepare("DELETE FROM email_verifications WHERE email = ?").bind(email).run();
      console.error("[auth/send-code] Resend rejected request", { status: response.status });
      return Response.json({ error: "驗證郵件發送失敗，請稍後重試" }, { status: 502 });
    }
    return Response.json({ success: true, message: "驗證碼已發送，請檢查收件匣及垃圾郵件匣" });
  } catch (error) {
    console.error("[auth/send-code] failed", { name: error?.name || "UnknownError" });
    return Response.json({ error: "暫時無法發送驗證碼" }, { status: 500 });
  }
}
