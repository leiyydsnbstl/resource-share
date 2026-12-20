import { hashPassword } from "../../_shared/auth.js";

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254 ||
        password.length < 12 || password.length > 1024) {
      return Response.json({ error: "請提供有效郵箱，密碼至少12位" }, { status: 400 });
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

    // Diagnostic logging only: never log request data, credentials, hashes, or environment values.
    const errorName = typeof error?.name === "string" ? error.name : "UnknownError";
    const errorMessage = typeof error?.message === "string"
      ? error.message.slice(0, 300)
      : "No error message available";
    const errorStack = typeof error?.stack === "string"
      ? error.stack.split("\n").slice(0, 5).join(" | ")
      : undefined;

    console.error("[auth/register] failed", {
      name: errorName,
      message: errorMessage,
      stack: errorStack
    });

    return Response.json({ error: "註冊服務暫時無法使用" }, { status: 500 });
  }
}
