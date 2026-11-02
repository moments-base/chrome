export function fail(code) {
  throw new Error(code);
}

export function validateConfig(config) {
  try {
    const api = new URL(config.API_BASE);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname);
    if (
      (api.protocol !== "https:" && !(local && api.protocol === "http:")) ||
      api.origin !== config.API_BASE ||
      api.hostname === "example.com" || api.hostname.endsWith(".example.com") ||
      typeof config.GOOGLE_CLIENT_ID !== "string" ||
      !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(config.GOOGLE_CLIENT_ID)
    ) fail("CONFIG_REQUIRED");
    return config;
  } catch {
    fail("CONFIG_REQUIRED");
  }
}

export function authorizeMessage(message, sender, extensionId) {
  if (sender.id !== extensionId || !message || typeof message !== "object")
    return false;
  try {
    const url = new URL(sender.url);
    if (
      [
        "CREATE_TRACKING_IMAGE",
        "UPDATE_MAIL",
        "GET_TRACKING_CONTEXT",
        "RESUME_TRACKING",
      ].includes(message.type)
    ) {
      return Boolean(sender.tab) && url.origin === "https://mail.google.com";
    }
    return (
      ["GET_STATUS", "LOGIN", "LOGOUT"].includes(message.type) &&
      sender.url === `chrome-extension://${extensionId}/popup.html`
    );
  } catch {
    return false;
  }
}

export function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function makePkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(verifier),
      ),
    ),
  );
  return { verifier, state, challenge };
}

export function parseCallback(raw, pending, now = Date.now()) {
  try {
    const url = new URL(raw);
    const expected = new URL(pending.redirectUri);
    const issuers = url.searchParams.getAll("iss");
    if (
      url.origin !== expected.origin ||
      url.pathname !== expected.pathname ||
      url.username ||
      url.password ||
      url.hash ||
      !Number.isFinite(pending.createdAt) ||
      now - pending.createdAt > 10 * 60_000 ||
      url.searchParams.getAll("state").length !== 1 ||
      url.searchParams.get("state") !== pending.state ||
      url.searchParams.getAll("code").length !== 1 ||
      !url.searchParams.get("code") ||
      (issuers.length > 0 &&
        (issuers.length !== 1 || issuers[0] !== "https://accounts.google.com"))
    ) {
      fail("INVALID_CALLBACK");
    }
    return url.searchParams.get("code");
  } catch {
    fail("INVALID_CALLBACK");
  }
}

// JWT의 서명 검증은 서버 담당. 클라이언트는 형식/만료만 확인합니다.
export function tokenExpiry(token) {
  try {
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
      fail("INVALID_TOKEN");
    const payload = token
      .split(".")[1]
      .replaceAll("-", "+")
      .replaceAll("_", "/");
    const { exp } = JSON.parse(
      atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")),
    );
    if (!Number.isFinite(exp)) fail("INVALID_TOKEN");
    return exp * 1000;
  } catch {
    fail("INVALID_TOKEN");
  }
}

export function validateTrackingId(id) {
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    fail("INVALID_TRACKING_ID");
  return id;
}

export function validateTracking(result, apiBase) {
  const trackingId = validateTrackingId(result?.trackingId);
  return {
    trackingId,
    imageUrl: `${apiBase}/api/mail/tracking-images/${trackingId}`,
  };
}

export function validateMail(message) {
  validateTrackingId(message.trackingId);
  if (
    typeof message.title !== "string" ||
    message.title.length > 255 ||
    typeof message.content !== "string"
  )
    fail("INVALID_MAIL_CONTENT");
  return { title: message.title, content: message.content };
}

export function publicProfile(profile) {
  if (!profile || typeof profile.email !== "string" || !profile.email)
    fail("INVALID_PROFILE");
  return {
    email: profile.email,
    name: typeof profile.name === "string" ? profile.name : "",
  };
}
