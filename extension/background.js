import "./config.js";

const API_BASE = globalThis.CRM_CONFIG.API_BASE;
class ConnectionError extends Error {}
let connectJob;
let loginJob;

function validateApiBase() {
  let apiOrigin;
  try {
    apiOrigin = new URL(API_BASE);
  } catch {
    throw new ConnectionError("config.js의 API_BASE를 서버 주소로 설정해 주세요.");
  }
  const localBackend = ["localhost", "127.0.0.1"].includes(apiOrigin.hostname);
  if (apiOrigin.origin !== API_BASE ||
    (apiOrigin.protocol !== "https:" && !(localBackend && apiOrigin.protocol === "http:")))
    throw new ConnectionError("config.js의 API_BASE를 HTTPS 서버 주소로 설정해 주세요.");
}

function tokenExpiresAt(token) {
  try {
    const encoded = token
      .split(".")[1]
      .replaceAll("-", "+")
      .replaceAll("_", "/");
    const { exp } = JSON.parse(
      atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
    );
    return Number.isFinite(exp) ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

async function currentToken() {
  const { accessToken, userId } = await chrome.storage.session.get([
    "accessToken",
    "userId",
  ]);
  if (accessToken && userId && tokenExpiresAt(accessToken) > Date.now() + 5000)
    return accessToken;
  if (accessToken)
    await chrome.storage.session.remove(["accessToken", "userId"]);
  return null;
}

async function api(path, options = {}) {
  validateApiBase();
  const accessToken = await currentToken();
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ConnectionError(
      "Gmail 연동을 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    );
  }
  if (response.status === 401 || response.status === 403)
    throw new ConnectionError("MomentsBase 로그인 후 다시 시도해 주세요.");
  if (!response.ok)
    throw new ConnectionError("Gmail 연동에 실패했습니다. 다시 시도해 주세요.");
  return response;
}

async function getStatus() {
  validateApiBase();
  const authenticated = Boolean(await currentToken());
  const { gmailConnected = false, gmailConnectedUserId } =
    await chrome.storage.local.get(["gmailConnected", "gmailConnectedUserId"]);
  const { userId } = await chrome.storage.session.get("userId");
  return {
    connected: gmailConnected && (!userId || userId === gmailConnectedUserId),
    authenticated,
    connecting: Boolean(connectJob),
  };
}

function parseOAuthCallback(callback, redirectUri, state) {
  if (!callback)
    throw new ConnectionError(
      "Google 인증을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  const result = new URL(callback);
  const expected = new URL(redirectUri);
  if (
    result.origin !== expected.origin ||
    result.pathname !== expected.pathname ||
    result.searchParams.getAll("state").length !== 1 ||
    result.searchParams.get("state") !== state
  )
    throw new ConnectionError(
      "Google 인증을 확인할 수 없습니다. 다시 시도해 주세요.",
    );
  if (result.searchParams.get("error"))
    throw new ConnectionError("Google 인증이 취소되었습니다.");
  const codes = result.searchParams.getAll("code");
  if (codes.length !== 1 || !codes[0])
    throw new ConnectionError(
      "Google 인증을 확인할 수 없습니다. 다시 시도해 주세요.",
    );
  return codes[0];
}

async function login() {
  const redirectUri = chrome.identity.getRedirectURL();
  const state = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", globalThis.CRM_CONFIG.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("state", state);
  let callback;
  try {
    callback = await chrome.identity.launchWebAuthFlow({
      url: url.href,
      interactive: true,
    });
  } catch {
    throw new ConnectionError(
      "MomentsBase 로그인을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  }
  const code = parseOAuthCallback(callback, redirectUri, state);
  const response = await api("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, redirectUri }),
  });
  const authorization = response.headers.get("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization);
  if (!match || tokenExpiresAt(match[1]) <= Date.now() + 5000)
    throw new ConnectionError(
      "MomentsBase 로그인을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  const profile = await response.json();
  if (!profile?.id)
    throw new ConnectionError(
      "MomentsBase 로그인을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  const { gmailConnected, gmailConnectedUserId } =
    await chrome.storage.local.get(["gmailConnected", "gmailConnectedUserId"]);
  if (gmailConnected && gmailConnectedUserId !== profile.id)
    await chrome.storage.local.remove([
      "gmailConnected",
      "gmailConnectedUserId",
    ]);
  await chrome.storage.session.set({
    accessToken: match[1],
    userId: profile.id,
  });
  return match[1];
}

async function ensureLogin() {
  const token = await currentToken();
  if (token) return token;
  if (!loginJob)
    loginJob = login().finally(() => {
      loginJob = undefined;
    });
  return loginJob;
}

async function connectGmail() {
  await ensureLogin();
  if ((await getStatus()).connected) return getStatus();
  const authorizationResponse = await api(
    "/api/auth/google/gmail/authorization-url",
  );
  const { authorizationUrl } = await authorizationResponse.json();
  let url;
  try {
    url = new URL(authorizationUrl);
  } catch {
    throw new ConnectionError(
      "Gmail 연동을 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    );
  }
  const state = url.searchParams.get("state");
  const redirectUri = url.searchParams.get("redirect_uri");
  const extensionRedirectUrl = chrome.identity.getRedirectURL();
  const extensionRedirect = new URL(extensionRedirectUrl);
  let expectedRedirect;
  try {
    expectedRedirect = new URL(redirectUri);
  } catch {
    throw new ConnectionError(
      "Gmail 연동을 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    );
  }
  if (
    url.origin !== "https://accounts.google.com" ||
    url.pathname !== "/o/oauth2/v2/auth" ||
    !state ||
    expectedRedirect.origin !== extensionRedirect.origin
  ) {
    throw new ConnectionError(
      "Gmail 연동을 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    );
  }

  let callback;
  try {
    callback = await chrome.identity.launchWebAuthFlow({
      url: url.href,
      interactive: true,
    });
  } catch {
    throw new ConnectionError(
      "Google 인증을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  }
  if (!callback)
    throw new ConnectionError(
      "Google 인증을 완료하지 못했습니다. 다시 시도해 주세요.",
    );
  const result = new URL(callback);
  if (
    result.origin !== expectedRedirect.origin ||
    result.pathname !== expectedRedirect.pathname ||
    result.searchParams.getAll("state").length !== 1 ||
    result.searchParams.get("state") !== state
  ) {
    throw new ConnectionError("Gmail 연동에 실패했습니다. 다시 시도해 주세요.");
  }
  if (result.searchParams.get("error"))
    throw new ConnectionError("Gmail 권한 요청이 취소되었습니다.");
  const codes = result.searchParams.getAll("code");
  if (codes.length !== 1 || !codes[0])
    throw new ConnectionError("Gmail 연동에 실패했습니다. 다시 시도해 주세요.");

  await api("/api/auth/google/gmail/connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: codes[0], state }),
  });
  const { userId } = await chrome.storage.session.get("userId");
  await chrome.storage.local.set({
    gmailConnected: true,
    gmailConnectedUserId: userId,
  });
  return { connected: true, connecting: false };
}

function validateMail(message) {
  const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  for (const key of ["to", "cc", "bcc"]) {
    if (
      !Array.isArray(message[key]) ||
      message[key].length > 100 ||
      message[key].some(
        (value) => typeof value !== "string" || !email.test(value),
      )
    )
      throw new ConnectionError("받는사람과 참조 주소를 확인해 주세요.");
  }
  if (!message.to.length)
    throw new ConnectionError("받는사람을 입력해 주세요.");
  if (typeof message.subject !== "string" || message.subject.length > 255)
    throw new ConnectionError("제목은 255자 이하로 입력해 주세요.");
  if (typeof message.bodyHtml !== "string" || !message.bodyHtml.trim())
    throw new ConnectionError("메일 본문을 입력해 주세요.");
  if (typeof message.trackingEnabled !== "boolean")
    throw new ConnectionError("추적 설정을 확인해 주세요.");
  return {
    to: message.to,
    cc: message.cc,
    bcc: message.bcc,
    subject: message.subject,
    bodyHtml: message.bodyHtml,
    trackingEnabled: message.trackingEnabled,
  };
}

async function submitMail(message, schedule = false) {
  const body = validateMail(message);
  body.scheduledAt = null;
  if (schedule) {
    const { scheduledAt } = message;
    if (
      typeof scheduledAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(
        scheduledAt,
      )
    )
      throw new ConnectionError("예약 일시 형식을 확인해 주세요.");
    body.scheduledAt = scheduledAt;
  }
  if (!(await getStatus()).connected)
    throw new ConnectionError("먼저 Gmail을 연동해 주세요.");
  const token = await ensureLogin();
  if (!(await getStatus()).connected)
    throw new ConnectionError("현재 계정으로 Gmail을 연동해 주세요.");
  let response;
  try {
    response = await fetch(`${API_BASE}/api/mails/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ConnectionError(
      schedule
        ? "예약 결과를 확인할 수 없습니다. 다시 예약하기 전에 예약 목록을 확인해 주세요."
        : "전송 결과를 확인할 수 없습니다. 다시 보내기 전에 Gmail 보낸편지함을 확인해 주세요.",
    );
  }
  if (response.status === 401) {
    await chrome.storage.session.remove("accessToken");
    throw new ConnectionError("로그인이 만료되었습니다. 다시 시도해 주세요.");
  }
  if (response.status === 403)
    throw new ConnectionError("Gmail 전송 권한을 확인해 주세요.");
  if (response.status === 400)
    throw new ConnectionError(
      !schedule
        ? "수신자와 메일 내용을 확인해 주세요."
        : "수신자, 메일 내용과 예약 일시를 확인해 주세요.",
    );
  if (!response.ok) {
    console.warn("Mail request returned HTTP", response.status);
    throw new ConnectionError(
      schedule
        ? "예약에 실패했습니다. 예약 목록을 확인한 뒤 다시 시도해 주세요."
        : "전송 결과를 확인할 수 없습니다. 다시 보내기 전에 Gmail 보낸편지함을 확인해 주세요.",
    );
  }
  return !schedule
    ? { sent: true, queued: response.status === 202 }
    : { scheduled: true, scheduledAt: message.scheduledAt };
}

async function getCampaigns() {
  const response = await api("/api/mails/campaigns");
  const campaigns = await response.json();
  if (!Array.isArray(campaigns)) throw new ConnectionError("캠페인 목록을 불러오지 못했습니다.");
  return campaigns;
}

async function getMomentsBaseSentIds() {
  validateApiBase();
  const token = await currentToken();
  if (!token) return [];
  let response;
  try {
    response = await fetch(`${API_BASE}/api/mails`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ConnectionError("보낸 메일 목록을 불러오지 못했습니다.");
  }
  if (response.status === 401) {
    await chrome.storage.session.remove(["accessToken", "userId"]);
    return [];
  }
  if (!response.ok) throw new ConnectionError("보낸 메일 목록을 불러오지 못했습니다.");
  const mails = await response.json();
  if (!Array.isArray(mails))
    throw new ConnectionError("보낸 메일 목록의 형식을 확인해 주세요.");
  return mails
    .filter((mail) => typeof mail?.id === "string")
    .map((mail) => ({ id: mail.id, viewCount: mail.viewCount }));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const popup = sender.url === chrome.runtime.getURL("integration.html");
  const gmailPage = sender.url?.startsWith("https://mail.google.com/");
  let composer = false;
  try {
    const url = new URL(sender.url);
    composer =
      url.origin === new URL(chrome.runtime.getURL("/")).origin &&
      url.pathname === "/compose.html";
  } catch {
    /* Ignore messages without a trusted extension URL. */
  }
  const mailRequest = ["SEND_MAIL", "SCHEDULE_MAIL"].includes(message?.type);
  if (
    ["GET_MOMENTSBASE_SENT_IDS", "GET_CAMPAIGNS"].includes(message?.type)
      ? !gmailPage
      : mailRequest
      ? !composer
      : !popup || !["GET_GMAIL_STATUS", "CONNECT_GMAIL"].includes(message?.type)
  )
    return false;

  const job = message.type === "GET_CAMPAIGNS"
    ? getCampaigns()
    : message.type === "GET_MOMENTSBASE_SENT_IDS"
    ? getMomentsBaseSentIds()
    : mailRequest
    ? submitMail(message, message.type === "SCHEDULE_MAIL")
    : message.type === "GET_GMAIL_STATUS"
      ? getStatus()
      : (async () => {
          if (!connectJob) {
            connectJob = connectGmail().finally(() => {
              connectJob = undefined;
            });
          }
          return connectJob;
        })();
  job
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) =>
      sendResponse({
        ok: false,
        error:
          error instanceof ConnectionError
            ? error.message
            : mailRequest
              ? message.type === "SCHEDULE_MAIL"
                ? "예약 결과를 확인할 수 없습니다. 예약 목록을 확인해 주세요."
                : "전송 결과를 확인할 수 없습니다. 다시 보내기 전에 Gmail 보낸편지함을 확인해 주세요."
              : "Gmail 연동에 실패했습니다. 다시 시도해 주세요.",
      }),
    );
  return true;
});
