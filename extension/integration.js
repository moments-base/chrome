const gmailConnectButton = document.getElementById("gmail-connect");
const connectionStatus = document.getElementById("connection-status");
const backendUrl = new URL(globalThis.CRM_CONFIG.API_BASE);

function renderStatus({ connected, authenticated, connecting }) {
  if (connected && !authenticated) {
    gmailConnectButton.textContent = "MomentsBase 로그인";
    gmailConnectButton.disabled = false;
    return;
  }
  gmailConnectButton.textContent = connected
    ? "연동 됨"
    : connecting
      ? "연동 중…"
      : "Gmail 연동";
  gmailConnectButton.disabled = (connected && authenticated) || connecting;
}

async function send(type) {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type });
  } catch {
    throw new Error(
      "Gmail 연동 상태를 확인할 수 없습니다. 다시 시도해 주세요.",
    );
  }
  if (!response?.ok)
    throw new Error(
      response?.error || "Gmail 연동에 실패했습니다. 다시 시도해 주세요.",
    );
  return response.data;
}

gmailConnectButton.addEventListener("click", async () => {
  connectionStatus.hidden = true;
  renderStatus({ connecting: true });
  try {
    if (backendUrl.protocol === "https:") {
      let granted;
      try {
        granted = await chrome.permissions.request({
          origins: [`${backendUrl.protocol}//${backendUrl.hostname}/*`],
        });
      } catch {
        throw new Error("연동을 계속하려면 접근을 허용해 주세요.");
      }
      if (!granted) throw new Error("연동을 계속하려면 접근을 허용해 주세요.");
    }
    renderStatus(await send("CONNECT_GMAIL"));
  } catch (error) {
    renderStatus({ connected: false, connecting: false });
    connectionStatus.textContent = error.message;
    connectionStatus.hidden = false;
  }
});

send("GET_GMAIL_STATUS")
  .then(renderStatus)
  .catch((error) => {
    connectionStatus.textContent = error.message;
    connectionStatus.hidden = false;
  });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.gmailConnected) {
    send("GET_GMAIL_STATUS").then(renderStatus).catch(() => {});
    connectionStatus.hidden = true;
  }
});
