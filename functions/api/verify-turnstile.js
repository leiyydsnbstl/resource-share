const SECRET_KEY = '0x4AAAAAAEZG0wk8Le7Z2GdtrhHmHQ4ETGk';

export async function onRequestPost(context) {
  const { request } = context;

  try {
    const body = await request.json();
    const token = body.token;

    if (!token) {
      return Response.json({ success: false, error: '缺少 token' }, { status: 400 });
    }

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: SECRET_KEY,
        response: token
      })
    });

    const outcome = await verifyRes.json();

    if (outcome.success) {
      return Response.json({ success: true });
    } else {
      return Response.json({ success: false, error: '验证失败' }, { status: 403 });
    }
  } catch (e) {
    return Response.json({ success: false, error: e.message }, { status: 500 });
  }
}
