import "./config.js";
import "./errors.js";
import {
  authorizeMessage,
  fail,
  validateConfig,
  makePkce,
  parseCallback,
  tokenExpiry,
  validateTracking,
  validateMail,
  validateTrackingId,
  publicProfile,
} from "./core.js";

const config = globalThis.CRM_CONFIG;
const session = chrome.storage.session;
const ready = session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let loginJob;
let generation = 0;
const saves = new Map();

async function trackingContext(expected) {
  const token = await getToken();
  const { authContext } = await session.get("authContext");
  if (!authContext || (expected !== undefined && expected !== authContext))
    fail("ACCOUNT_CHANGED");
  return { token, contextId: authContext };
}

async function linkedMail(message) {
  validateTrackingId(message.trackingId);
  const auth = await trackingContext(message.contextId || "");
  const key = `mail:${message.trackingId}`;
  if ((await session.get(key))[key] !== auth.contextId)
    fail("DRAFT_NOT_LINKED");
  return auth;
}

async function request(path, options = {}) {
  validateConfig(config);
  try {
    return await fetch(`${config.API_BASE}${path}`, {
      ...options,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    fail("NETWORK_ERROR");
  }
}

async function clearToken(token) {
  const current = await session.get("accessToken");
  if (current.accessToken === token)
    await session.remove(["accessToken", "authContext"]);
}

async function getToken() {
  const { accessToken } = await session.get("accessToken");
  if (!accessToken) fail("LOGIN_REQUIRED");
  try {
    if (tokenExpiry(accessToken) <= Date.now() + 5000) fail("LOGIN_REQUIRED");
  } catch {
    await clearToken(accessToken);
    fail("LOGIN_REQUIRED");
  }
  return accessToken;
}

async function authenticated(path, method, auth, body) {
  await trackingContext(auth.contextId);
  const token = auth.token;
  const response = await request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status === 401) {
    await clearToken(token);
    fail("LOGIN_REQUIRED");
  }
  if (response.status === 403) fail("FORBIDDEN");
  if (response.status === 402) fail("PLAN_REQUIRED");
  if (response.status === 400) fail("INVALID_MAIL_CONTENT");
  return response;
}

async function getProfile(token) {
  const response = await request("/api/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    await clearToken(token);
    fail("LOGIN_REQUIRED");
  }
  if (response.status === 403) fail("FORBIDDEN");
  if (!response.ok) fail("REQUEST_FAILED");
  try {
    return publicProfile(await response.json());
  } catch {
    fail("INVALID_PROFILE");
  }
}

async function login() {
  validateConfig(config);
  const epoch = generation;
  const pending = {
    ...(await makePkce()),
    redirectUri: chrome.identity.getRedirectURL("auth"),
    createdAt: Date.now(),
  };
  await session.set({ pendingAuth: pending });
  try {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", config.GOOGLE_CLIENT_ID);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
    url.searchParams.set("state", pending.state);
    url.searchParams.set("redirect_uri", pending.redirectUri);
    let callback;
    try {
      callback = await chrome.identity.launchWebAuthFlow({
        url: url.href,
        interactive: true,
      });
    } catch {
      fail("LOGIN_CANCELLED");
    }
    const saved = (await session.get("pendingAuth")).pendingAuth;
    if (epoch !== generation || saved?.state !== pending.state)
      fail("INVALID_CALLBACK");
    const code = parseCallback(callback, saved);
    const response = await request("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        redirectUri: saved.redirectUri,
      }),
    });
    if ([404, 405, 501].includes(response.status)) fail("AUTH_NOT_IMPLEMENTED");
    if (!response.ok) fail("REQUEST_FAILED");
    const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(
      response.headers.get("Authorization") || "",
    );
    if (!match || tokenExpiry(match[1]) <= Date.now() + 5000)
      fail("INVALID_TOKEN");
    const profile = await getProfile(match[1]);
    if (epoch !== generation) fail("LOGIN_CANCELLED");
    await session.set({
      accessToken: match[1],
      authContext: (await makePkce()).state,
    });
    // 로그아웃과 저장이 겹쳐도 늦은 로그인 결과를 남기지 않습니다.
    if (epoch !== generation) {
      await clearToken(match[1]);
      fail("LOGIN_CANCELLED");
    }
    return { authenticated: true, profile };
  } finally {
    const saved = (await session.get("pendingAuth")).pendingAuth;
    if (saved?.state === pending.state) await session.remove("pendingAuth");
  }
}

async function handle(message) {
  await ready;
  if (message.type === "LOGOUT") {
    generation++;
    await session.remove(["accessToken", "pendingAuth", "authContext"]);
    return { authenticated: false };
  }
  if (message.type === "GET_STATUS") {
    const metadata = {
      apiBase: config.API_BASE,
      redirectUri: chrome.identity.getRedirectURL("auth"),
      loginPending: Boolean(loginJob),
    };
    try {
      validateConfig(config);
    } catch {
      return { ...metadata, authenticated: false, configured: false };
    }
    try {
      const token = await getToken();
      return {
        ...metadata,
        configured: true,
        authenticated: true,
        profile: await getProfile(token),
      };
    } catch (error) {
      if (error.message === "LOGIN_REQUIRED")
        return { ...metadata, configured: true, authenticated: false };
      throw error;
    }
  }
  if (message.type === "LOGIN") {
    if (loginJob) fail("LOGIN_BUSY");
    loginJob = login();
    try {
      return await loginJob;
    } finally {
      loginJob = undefined;
    }
  }
  if (message.type === "GET_TRACKING_CONTEXT") {
    const { contextId } = await trackingContext();
    return { contextId };
  }
  if (message.type === "RESUME_TRACKING") {
    await linkedMail(message);
    return validateTracking(message, config.API_BASE);
  }
  if (message.type === "UPDATE_MAIL") {
    const body = validateMail(message);
    // 같은 ID를 쓰는 여러 탭의 요청도 직렬화하며 실패한 요청은 자동 재송신하지 않습니다.
    const previous = saves.get(message.trackingId) || Promise.resolve();
    const job = previous
      .catch(() => {})
      .then(async () => {
        const auth = await linkedMail(message);
        const response = await authenticated(
          `/api/mail/${message.trackingId}`,
          "PATCH",
          auth,
          body,
        );
        await trackingContext(auth.contextId);
        if (![200, 204].includes(response.status)) fail("UPDATE_FAILED");
        return { saved: true };
      });
    saves.set(message.trackingId, job);
    try {
      return await job;
    } finally {
      if (saves.get(message.trackingId) === job)
        saves.delete(message.trackingId);
    }
  }
  if (message.type === "CREATE_TRACKING_IMAGE") {
    const epoch = generation;
    const auth = await trackingContext(message.contextId || "");
    const response = await authenticated("/api/mail/images", "POST", auth);
    if (epoch !== generation) fail("LOGIN_REQUIRED");
    if ([204, 404, 405, 501].includes(response.status))
      fail("TRACKING_NOT_IMPLEMENTED");
    if (![200, 201].includes(response.status)) fail("REQUEST_FAILED");
    let result;
    try {
      result = await response.json();
    } catch {
      fail("INVALID_TRACKING_ID");
    }
    if (epoch !== generation) fail("LOGIN_REQUIRED");
    await trackingContext(auth.contextId);
    const tracking = validateTracking(result, config.API_BASE);
    await session.set({ [`mail:${tracking.trackingId}`]: auth.contextId });
    await trackingContext(auth.contextId);
    return tracking;
  }
  fail("INVALID_MESSAGE");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!authorizeMessage(message, sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: "INVALID_MESSAGE" });
    return false;
  }
  handle(message)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => {
      const code = Object.hasOwn(globalThis.CRM_ERRORS, error.message)
        ? error.message
        : "REQUEST_FAILED";
      sendResponse({ ok: false, error: code });
    });
  return true;
});
