import { createAuthToken, hashPassword, verifyPassword } from "../../_shared/auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.AUTH_TOKEN_SECRET || env.AUTH_TOKEN_SECRET.length < 32) {
    return Response.json({ error: "登入服務尚未完成安全配置" }, { status: 503 });
  }

  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password || email.length > 254 || password.length > 1024) {
      return Response.json({ error: "郵箱或密碼無效" }, { status: 400 });
    }

    const user = await env.DB.prepare(
      "SELECT id, email, password_hash, is_admin FROM users WHERE lower(email) = ?"
    ).bind(email).first();

    console.info("[auth/login] user lookup", { found: Boolean(user) });
    if (!user) {
      return Response.json({ error: "郵箱或密碼錯誤" }, { status: 401 });
    }

    const verification = await verifyPassword(password, user.password_hash);
    console.info("[auth/login] password verification", {
      valid: verification.valid,
      needsUpgrade: verification.needsUpgrade
    });
    if (!verification.valid) {
      return Response.json({ error: "郵箱或密碼錯誤" }, { status: 401 });
    }

    if (verification.needsUpgrade) {
      const upgradedHash = await hashPassword(password);
      await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(upgradedHash, user.id).run();
    }

    const token = await createAuthToken(user, env.AUTH_TOKEN_SECRET);
    return Response.json({
      success: true,
      token,
      email: user.email,
      is_admin: user.is_admin === 1
    });
  } catch (error) {
    console.error("[auth/login] failed", {
      name: typeof error?.name === "string" ? error.name : "UnknownError",
      message: typeof error?.message === "string" ? error.message.slice(0, 300) : "No error message available"
    });
    return Response.json({ error: "登入服務暫時無法使用" }, { status: 500 });
  }
}
