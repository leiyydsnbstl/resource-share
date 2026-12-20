import { hashPassword } from "../../_shared/auth.js";

async function verifyTurnstile(token, request, secret) {
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) {
    return false;
  }

  const formData = new FormData();
  formData.set("secret", secret);
  formData.set("response", token);

  const remoteIp = request.headers.get("CF-Connecting-IP");
  if (remoteIp) formData.set("remoteip", remoteIp);

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: formData
  });

  if (!response.ok) return false;

  const result = await response.json();
  const requestHostname = new URL(request.url).hostname.toLowerCase();

  return result.success === true &&
    typeof result.hostname === "string" &&
    result.hostname.toLowerCase() === requestHostname;
}

export async function onRequestPost({ request, env }) {
  try {
    if (typeof env.TURNSTILE_SECRET_KEY !== "string" || !env.TURNSTILE_SECRET_KEY) {
      return Response.json({ error: "註冊安全驗證尚未完成配置" }, { status: 503 });
    }

    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254 ||
        password.length < 12 || password.length > 1024) {
      return Response.json({ error: "請提供有效郵箱，密碼至少12位" }, { status: 400 });
    }

    let verified = false;
    try {
      verified = await verifyTurnstile(turnstileToken, request, env.TURNSTILE_SECRET_KEY);
    } catch (error) {
      console.error("[auth/register] Turnstile verification unavailable", {
        name: typeof error?.name === "string" ? error.name : "UnknownError"
      });
      return Response.json({ error: "安全驗證服務暫時無法使用，請稍後重試" }, { status: 503 });
    }

    if (!verified) {
      return Response.json({ error: "Cloudflare 安全驗證未通過，請重新驗證" }, { status: 403 });
    }

    const passwordHash = await hashPassword(password);
    await env.DB.prepare(
      "INSERT INTO users (email, password_hash, is_admin) VALUES (?, ?, 0)"
    ).bind(email, passwordHash).run();

    return Response.json({ success: true, message: "註冊成功" });
  } catch (error) {
    if (error?.message?.includes("UNIQUE")) {
      return Response.json({ error: "郵箱已存在" }, { status: 409 });
    }

    const errorName = typeof error?.name === "string" ? error.name : "UnknownError";
    const errorMessage = typeof error?.message === "string"
      ? error.message.slice(0, 300)
      : "No error message available";
    const errorStack = typeof error?.stack === "string"
      ? error.stack.split("\\n").slice(0, 5).join(" | ")
      : undefined;

    console.error("[auth/register] failed", {
      name: errorName,
      message: errorMessage,
      stack: errorStack
    });

    return Response.json({ error: "註冊服務暫時無法使用" }, { status: 500 });
  }
}
