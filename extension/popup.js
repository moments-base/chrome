const $ = (id) => document.getElementById(id);
let busy = false;
let refreshing = false;
let loginPending = false;
async function send(type) {
  const response = await chrome.runtime.sendMessage({ type });
  if (!response?.ok) throw new Error(response?.error || "REQUEST_FAILED");
  return response.data;
}
function errorText(error) {
  return (
    globalThis.CRM_ERRORS[error.message] || globalThis.CRM_ERRORS.REQUEST_FAILED
  );
}
async function refresh() {
  if (refreshing || busy) return;
  refreshing = true;
  try {
    const data = await send("GET_STATUS");
    loginPending = data.loginPending;
    const api = $("api");
    const redirect = $("redirect");
    if (api) api.textContent = data.apiBase;
    if (redirect) redirect.textContent = data.redirectUri;
    $("account").textContent = data.authenticated
      ? data.profile.name || data.profile.email
      : "연결되지 않음";
    $("email").textContent = data.authenticated
      ? data.profile.email
      : "Chrome 및 Gmail 계정과 다를 수 있습니다.";
    $("login").hidden = data.authenticated;
    $("login").disabled = !data.configured || data.loginPending;
    $("login").textContent = data.loginPending
      ? "로그인 진행 중…"
      : "서비스 로그인";
    $("logout").hidden = !data.authenticated && !data.loginPending;
    if (!data.configured)
      $("status").textContent = globalThis.CRM_ERRORS.CONFIG_REQUIRED;
  } catch (error) {
    $("status").textContent = errorText(error);
    $("account").textContent = "연결 상태 확인 실패";
    $("login").hidden = false;
    $("login").disabled = false;
    $("logout").hidden = false;
  } finally {
    refreshing = false;
  }
}
for (const [id, type] of [
  ["login", "LOGIN"],
  ["logout", "LOGOUT"],
]) {
  $(id).addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    $("login").disabled = true;
    $("logout").disabled = true;
    $("status").textContent =
      type === "LOGIN"
        ? "열린 로그인 창에서 서비스 연결을 완료하세요."
        : "연결을 해제합니다…";
    try {
      await send(type);
      $("status").textContent =
        type === "LOGOUT"
          ? "이 확장의 연결을 해제했습니다. 웹 로그인은 유지됩니다."
          : "서비스 계정이 연결되었습니다.";
    } catch (error) {
      $("status").textContent = errorText(error);
    } finally {
      busy = false;
      $("logout").disabled = false;
      await refresh();
    }
  });
}
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "session") void refresh();
});
// 팝업을 재열었을 때 로그인 취소/실패도 반영합니다. 토큰 저장 변경이 없는 경우가 있습니다.
setInterval(() => {
  if (loginPending) void refresh();
}, 2000);
void refresh();
