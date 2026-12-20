const PASSWORD_ITERATIONS = 210000;
const TOKEN_LIFETIME_MS = 12 * 60 * 60 * 1000;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function derivePasswordHash(password, salt, iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordHash(password, salt);
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return { valid: false, needsUpgrade: false };

  if (stored.startsWith("pbkdf2-sha256$")) {
    const parts = stored.split("$");
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
      return { valid: false, needsUpgrade: false };
    }
    try {
      const salt = fromBase64Url(parts[2]);
      const expected = fromBase64Url(parts[3]);
      const actual = await derivePasswordHash(password, salt, iterations);
      if (actual.length !== expected.length) return { valid: false, needsUpgrade: false };
      const valid = await crypto.subtle.digest("SHA-256", actual).then(async digest => {
        const expectedDigest = await crypto.subtle.digest("SHA-256", expected);
        return toHex(new Uint8Array(digest)) === toHex(new Uint8Array(expectedDigest));
      });
      return { valid, needsUpgrade: valid && iterations < PASSWORD_ITERATIONS };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  // One-time compatibility path for existing SHA-256 accounts.
  if (/^[a-f0-9]{64}$/i.test(stored)) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
    const valid = toHex(new Uint8Array(digest)) === stored.toLowerCase();
    return { valid, needsUpgrade: valid };
  }
  return { valid: false, needsUpgrade: false };
}

async function importHmacKey(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("AUTH_TOKEN_SECRET must be configured with at least 32 characters");
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createAuthToken(user, secret) {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({
    id: user.id,
    exp: Date.now() + TOKEN_LIFETIME_MS
  })));
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyAuthToken(token, secret) {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await importHmacKey(secret);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(parts[1]),
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    if (!Number.isSafeInteger(data.id) || !Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}
