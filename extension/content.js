(() => {
  const adapter = CRM_GMAIL;
  const states = new Map();
  const notice =
    "활성화하면 이 작성창의 제목·본문이 서비스 계정에 저장됩니다. 수신자는 수집하지 않습니다.";
  const limitation =
    "이미지 삽입됨 · 현재 서버의 이미지 반환은 미구현이며, 저장은 발송/열람 성공을 뜻하지 않습니다.";
  async function send(message) {
    let response;
    try {
      response = await chrome.runtime.sendMessage(message);
    } catch {
      throw new Error("EXTENSION_RELOADED");
    }
    if (!response?.ok) throw new Error(response?.error || "REQUEST_FAILED");
    return response.data;
  }
  function render(s) {
    const label = s.busy
      ? "연결 중…"
      : s.sync
        ? s.sync.paused
          ? "최신 내용 저장 재시도"
          : "지금 저장"
        : adapter.hasTracking(s.editor)
          ? "저장 연결 재개"
          : "추적 활성화 및 저장";
    if (s.button.textContent !== label) s.button.textContent = label;
    s.button.disabled = s.busy;
    s.stop.hidden = !s.sync && !s.result && !adapter.hasTracking(s.editor);
  }
  function reset(s, text, remove = false) {
    s.version++;
    s.sync?.stop();
    s.sync = null;
    s.result = null;
    s.contextId = null;
    s.busy = false;
    if (remove) adapter.remove(s.editor);
    s.status.textContent = text;
    render(s);
  }
  function showError(s, error) {
    if (["LOGIN_REQUIRED", "ACCOUNT_CHANGED"].includes(error.message))
      reset(s, CRM_ERRORS[error.message]);
    else
      s.status.textContent =
        CRM_ERRORS[error.message] || CRM_ERRORS.UPDATE_FAILED;
    render(s);
  }
  async function activate(s) {
    if (s.busy) return;
    if (s.sync) {
      await s.sync.flush();
      render(s);
      return;
    }
    s.busy = true;
    const version = s.version;
    render(s);
    try {
      adapter.read(s.editor); // 제목/편집기 검증은 POST 전에 수행합니다.
      const { contextId } = await send({ type: "GET_TRACKING_CONTEXT" });
      if (s.version !== version) return;
      s.contextId = contextId;
      const existing = adapter.trackingId(s.editor);
      const result = existing
        ? await send({
            type: "RESUME_TRACKING",
            trackingId: existing,
            contextId,
          })
        : await send({ type: "CREATE_TRACKING_IMAGE", contextId });
      if (s.version !== version || !s.editor.isConnected) return;
      s.result = result;
      s.sync = CRM_CREATE_SYNC({
        read: () => adapter.read(s.editor),
        save: (snapshot) =>
          send({
            type: "UPDATE_MAIL",
            ...snapshot,
            trackingId: result.trackingId,
            contextId,
          }),
        onStatus: (text) => {
          s.status.textContent = text;
        },
        onSaved: () => {
          if (!adapter.hasTracking(s.editor))
            adapter.insert(s.editor, result.imageUrl);
          s.status.textContent = "제목·본문 저장 완료. " + limitation;
          render(s);
        },
        onError: (error) => showError(s, error),
      });
      await s.sync.flush();
    } catch (error) {
      if (s.version === version) showError(s, error);
    } finally {
      if (s.version === version) {
        s.busy = false;
        render(s);
      }
    }
  }
  function scan() {
    for (const [editor, s] of states) {
      if (!editor.isConnected) {
        s.sync?.stop();
        s.version++;
        s.controls.remove();
        states.delete(editor);
      }
    }
    for (const editor of adapter.editors()) {
      let s = states.get(editor);
      if (!s) {
        const controls = document.createElement("div");
        controls.className = "crm-tracking-controls";
        controls.setAttribute("contenteditable", "false");
        const button = document.createElement("button");
        button.type = "button";
        const stop = document.createElement("button");
        stop.type = "button";
        stop.textContent = "연결 해제";
        stop.title =
          "자동 저장을 중지하고 이 작성창의 추적 이미지를 제거합니다. 서버에 저장한 메일은 삭제하지 않습니다.";
        const disclosure = document.createElement("span");
        disclosure.textContent = notice;
        const status = document.createElement("span");
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        controls.append(disclosure, button, stop, status);
        s = {
          editor,
          controls,
          button,
          stop,
          status,
          version: 0,
          busy: false,
          sync: null,
          result: null,
          contextId: null,
        };
        button.addEventListener("click", () => void activate(s));
        stop.addEventListener("click", () =>
          reset(
            s,
            "저장을 중지하고 이미지를 제거했습니다. 서버의 기존 기록은 유지됩니다.",
            true,
          ),
        );
        states.set(editor, s);
      }
      if (s.controls.parentNode !== editor.parentNode)
        adapter.mount(editor, s.controls);
      render(s);
    }
  }
  document.addEventListener(
    "input",
    (event) => {
      for (const s of states.values())
        if (s.sync && adapter.isEdit(s.editor, event.target)) s.sync.change();
    },
    true,
  );
  document.addEventListener(
    "change",
    (event) => {
      for (const s of states.values())
        if (s.sync && adapter.isEdit(s.editor, event.target)) s.sync.change();
    },
    true,
  );
  let checking = false;
  setInterval(async () => {
    if (checking || ![...states.values()].some((s) => s.contextId)) return;
    checking = true;
    // 응답 대기 중 사용자가 해제/재연결한 작성창에는 이전 조회를 적용하지 않습니다.
    const pending = [...states.values()]
      .filter((s) => s.contextId)
      .map((s) => ({ s, version: s.version, contextId: s.contextId }));
    try {
      const { contextId } = await send({ type: "GET_TRACKING_CONTEXT" });
      for (const { s, version, contextId: previous } of pending)
        if (s.version === version && s.contextId === previous && previous !== contextId)
          reset(s, CRM_ERRORS.ACCOUNT_CHANGED);
    } catch (error) {
      for (const { s, version, contextId } of pending)
        if (s.version === version && s.contextId === contextId)
          // 통신 실패는 계정 변경의 증거가 아닙니다. ID와 저장 재시도 상태를 유지합니다.
          showError(s, error);
    } finally {
      checking = false;
    }
  }, 2000);
  let timer;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      scan();
    }, 100);
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["contenteditable", "src"],
  });
  scan();
})();
