import { hashPassword } from "../../_shared/auth.js";

async function verifyHCaptcha(token, request, secret, sitekey) {
  if (typeof token !== "string" || token.length < 1 || token.length > 4096) return false;
  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  form.set("sitekey", sitekey);
  const remoteIp = request.headers.get("CF-Connecting-IP");
  if (remoteIp) form.set("remoteip", remoteIp);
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

export async function onRequestPost({ request, env }) {
  try {
    if (typeof env.HCAPTCHA_SECRET !== "string" || !env.HCAPTCHA_SECRET) {
      return Response.json({ error: "註冊安全驗證尚未完成配置" }, { status: 503 });
    }
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const hcaptchaToken = typeof body.hcaptchaToken === "string" ? body.hcaptchaToken : "";
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254 ||
        password.length < 12 || password.length > 1024) {
      return Response.json({ error: "請提供有效郵箱，密碼至少12位" }, { status: 400 });
    }

    const captchaVerified = await verifyHCaptcha(
      hcaptchaToken, request, env.HCAPTCHA_SECRET, "a23c5554-afd4-4280-b90c-cfbcd61ccaec"
    );
    if (!captchaVerified) {
      return Response.json({ error: "hCaptcha 安全驗證未通過，請重新驗證" }, { status: 403 });
    }

    const now = Math.floor(Date.now() / 1000);
    const emailVerification = await env.DB.prepare(
      "SELECT verified_at, expires_at FROM email_verifications WHERE email = ?"
    ).bind(email).first();
    if (!emailVerification || !emailVerification.verified_at ||
        Number(emailVerification.expires_at) < now ||
        now - Number(emailVerification.verified_at) > 600) {
      return Response.json({ error: "請先完成郵箱驗證，驗證狀態有效期為 10 分鐘" }, { status: 403 });
    }

    const passwordHash = await hashPassword(password);
    await env.DB.prepare(
      "INSERT INTO users (email, password_hash, is_admin) VALUES (?, ?, 0)"
    ).bind(email, passwordHash).run();
    await env.DB.prepare("DELETE FROM email_verifications WHERE email = ?").bind(email).run();
    return Response.json({ success: true, message: "註冊成功" });
  } catch (error) {
    if (error?.message?.includes("UNIQUE")) {
      return Response.json({ error: "郵箱已存在" }, { status: 409 });
    }
    console.error("[auth/register] failed", {
      name: typeof error?.name === "string" ? error.name : "UnknownError"
    });
    return Response.json({ error: "註冊服務暫時無法使用" }, { status: 500 });
  }
}
