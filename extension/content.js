(() => {
  const adapter = CRM_GMAIL;
  const states = new Map();
  const CONTEXT_CHECK_INTERVAL = 2000;
  const SCAN_DELAY = 100;
  const MAX_EXCEL_SIZE = 5 * 1024 * 1024;
  const MAX_EXCEL_RECIPIENTS = 30;
  const EMAIL_PATTERN =
    /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi;

  let checkingContext = false;
  let scanTimer;

  const notice =
    "활성화하면 추적 이미지만 삽입하고, 제목·본문은 메일을 보낼 때 저장합니다. 수신자는 수집하지 않습니다.";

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

  function trackingEnabled(state) {
    return Boolean(state.result || adapter.hasTracking(state.editor));
  }

  function render(state) {
    const enabled = trackingEnabled(state);
    state.toggle.setAttribute("aria-checked", String(enabled));
    state.toggle.disabled = state.busy || state.saving || state.importing;
    state.excelButton.disabled = state.busy || state.saving || state.importing;
  }

  function excelEmails(workbook) {
    const emails = [];
    const seen = new Set();
    function visit(value) {
      if (typeof value === "string") {
        for (const match of value.matchAll(EMAIL_PATTERN)) {
          const email = match[0];
          const key = email.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            emails.push(email);
          }
          if (emails.length > MAX_EXCEL_RECIPIENTS)
            throw new Error("EXCEL_RECIPIENT_LIMIT");
        }
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (value && Array.isArray(value.data)) visit(value.data);
    }
    visit(workbook);
    return emails;
  }

  async function importExcel(state, file) {
    if (state.importing) return;
    state.importing = true;
    render(state);
    state.status.textContent = "엑셀에서 이메일 주소를 읽는 중…";
    try {
      if (!file.name.toLowerCase().endsWith(".xlsx"))
        throw new Error("EXCEL_FILE_TYPE");
      if (file.size > MAX_EXCEL_SIZE) throw new Error("EXCEL_FILE_SIZE");
      const workbook = await globalThis.readXlsxFile(file);
      const emails = excelEmails(workbook);
      if (!emails.length) throw new Error("EXCEL_EMAIL_EMPTY");
      const added = adapter.addRecipients(state.editor, emails);
      state.status.textContent = `엑셀의 이메일 ${added}개를 받는 사람에 추가했습니다.`;
    } catch (error) {
      const messages = {
        EXCEL_FILE_TYPE: ".xlsx 형식의 엑셀 파일을 선택해 주세요.",
        EXCEL_FILE_SIZE: "엑셀 파일은 5MB 이하만 사용할 수 있습니다.",
        EXCEL_EMAIL_EMPTY: "엑셀에서 이메일 주소를 찾지 못했습니다.",
        EXCEL_RECIPIENT_LIMIT: "한 번에 이메일 주소를 30개까지 추가할 수 있습니다.",
        RECIPIENT_INPUT_NOT_FOUND:
          "받는 사람 입력란을 찾지 못했습니다. 작성창을 다시 열어 시도해 주세요.",
      };
      state.status.textContent =
        messages[error.message] ||
        "엑셀 파일을 읽지 못했습니다. 파일 형식과 내용을 확인해 주세요.";
    } finally {
      state.importing = false;
      state.excelInput.value = "";
      render(state);
    }
  }

  function reset(state, text, { removeImage = false } = {}) {
    state.version++;
    state.result = null;
    state.contextId = null;
    state.busy = false;
    state.saving = false;
    if (removeImage) adapter.remove(state.editor);
    state.status.textContent = text;
    render(state);
  }

  function showError(state, error) {
    if (["LOGIN_REQUIRED", "ACCOUNT_CHANGED"].includes(error.message))
      reset(state, CRM_ERRORS[error.message]);
    else
      state.status.textContent =
        CRM_ERRORS[error.message] || CRM_ERRORS.UPDATE_FAILED;
    render(state);
  }

  function requestTracking(editor, contextId) {
    const trackingId = adapter.trackingId(editor);
    if (trackingId)
      return send({ type: "RESUME_TRACKING", trackingId, contextId });
    return send({ type: "CREATE_TRACKING_IMAGE", contextId });
  }

  async function activate(state) {
    if (state.busy) return;
    if (trackingEnabled(state)) return;
    state.busy = true;
    const version = state.version;
    render(state);
    try {
      const { contextId } = await send({ type: "GET_TRACKING_CONTEXT" });
      if (state.version !== version) return;
      state.contextId = contextId;
      const result = await requestTracking(state.editor, contextId);
      if (state.version !== version || !state.editor.isConnected) return;
      state.result = result;
      if (!adapter.hasTracking(state.editor))
        adapter.insert(state.editor, result.imageUrl);
      state.status.textContent =
        "추적 이미지를 삽입했습니다. 제목·본문은 메일을 보낼 때 저장합니다.";
    } catch (error) {
      if (state.version === version) showError(state, error);
    } finally {
      if (state.version === version) {
        state.busy = false;
        render(state);
      }
    }
  }

  async function saveOnSend(state) {
    if (!trackingEnabled(state) || state.saving) return;
    let snapshot, existingTrackingId;
    try {
      // Gmail이 작성창을 닫기 전에 전송할 내용을 먼저 캡처합니다.
      snapshot = adapter.read(state.editor);
      existingTrackingId = adapter.trackingId(state.editor);
    } catch (error) {
      showError(state, error);
      return;
    }
    state.saving = true;
    const version = state.version;
    render(state);
    state.status.textContent = "전송할 제목·본문 저장 중…";
    try {
      let { contextId, result } = state;
      if (!contextId || !result) {
        ({ contextId } = await send({ type: "GET_TRACKING_CONTEXT" }));
        result = existingTrackingId
          ? await send({
              type: "RESUME_TRACKING",
              trackingId: existingTrackingId,
              contextId,
            })
          : await requestTracking(state.editor, contextId);
      }
      await send({
        type: "UPDATE_MAIL",
        ...snapshot,
        trackingId: result.trackingId,
        contextId,
      });
      if (state.version !== version) return;
      state.contextId = contextId;
      state.result = result;
      state.status.textContent = "전송할 제목·본문을 저장했습니다.";
    } catch (error) {
      if (state.version === version) showError(state, error);
    } finally {
      if (state.version === version) {
        state.saving = false;
        render(state);
      }
    }
  }

  function createState(editor) {
    const controls = document.createElement("div");
    controls.className = "crm-tracking-controls";
    controls.setAttribute("contenteditable", "false");
    const toggleControl = document.createElement("div");
    toggleControl.className = "crm-tracking-toggle-control";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "crm-tracking-toggle";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", "추적 활성화");
    toggle.title =
      "추적을 켜면 이미지를 삽입하고, 제목·본문은 메일을 보낼 때 저장합니다.";
    const toggleLabel = document.createElement("span");
    toggleLabel.className = "crm-tracking-toggle-label";
    toggleLabel.textContent = "추적 활성화";
    toggleControl.append(toggle, toggleLabel);
    const excelButton = document.createElement("button");
    excelButton.type = "button";
    excelButton.className = "crm-excel-button";
    excelButton.textContent = "엑셀 수신자";
    excelButton.title =
      "엑셀 파일의 이메일 주소를 찾아 이 작성창의 받는 사람에 추가합니다.";
    const excelInput = document.createElement("input");
    excelInput.type = "file";
    excelInput.accept =
      ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    excelInput.hidden = true;
    const disclosure = document.createElement("span");
    disclosure.className = "crm-tracking-disclosure";
    disclosure.textContent = notice;
    const status = document.createElement("span");
    status.className = "crm-tracking-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    controls.append(disclosure, toggleControl, excelButton, excelInput, status);
    const state = {
      editor,
      controls,
      toggle,
      toggleLabel,
      excelButton,
      excelInput,
      status,
      version: 0,
      busy: false,
      saving: false,
      importing: false,
      result: null,
      contextId: null,
    };
    toggle.addEventListener("click", () => {
      if (trackingEnabled(state)) {
        reset(
          state,
          "추적 이미지를 제거했습니다. 서버의 기존 기록은 유지됩니다.",
          { removeImage: true },
        );
        return;
      }
      void activate(state);
    });
    excelButton.addEventListener("click", () => excelInput.click());
    excelInput.addEventListener("change", () => {
      const [file] = excelInput.files;
      if (file) void importExcel(state, file);
    });
    return state;
  }

  function scan() {
    for (const [editor, state] of states) {
      if (!editor.isConnected) {
        state.version++;
        state.controls.remove();
        states.delete(editor);
      }
    }
    for (const editor of adapter.editors()) {
      let state = states.get(editor);
      if (!state) {
        state = createState(editor);
        states.set(editor, state);
      }
      adapter.mount(editor, state.controls);
      render(state);
    }
  }

  function handleSend(event) {
    for (const state of states.values()) {
      if (adapter.isSend(state.editor, event.target)) {
        void saveOnSend(state);
        return;
      }
    }
  }

  function handleSendShortcut(event) {
    if (
      event.key !== "Enter" ||
      (!event.ctrlKey && !event.metaKey) ||
      event.shiftKey ||
      event.altKey
    )
      return;
    for (const state of states.values()) {
      if (state.editor.contains(event.target)) {
        void saveOnSend(state);
        return;
      }
    }
  }

  function isCurrentContext({ state, version, contextId }) {
    return state.version === version && state.contextId === contextId;
  }

  async function checkContext() {
    if (checkingContext) return;
    // 응답 대기 중 사용자가 해제/재연결한 작성창에는 이전 조회를 적용하지 않습니다.
    const pending = [...states.values()]
      .filter((state) => state.contextId)
      .map((state) => ({
        state,
        version: state.version,
        contextId: state.contextId,
      }));
    if (!pending.length) return;
    checkingContext = true;
    try {
      const { contextId } = await send({ type: "GET_TRACKING_CONTEXT" });
      for (const snapshot of pending) {
        if (isCurrentContext(snapshot) && snapshot.contextId !== contextId)
          reset(snapshot.state, CRM_ERRORS.ACCOUNT_CHANGED);
      }
    } catch (error) {
      for (const snapshot of pending) {
        if (isCurrentContext(snapshot))
          // 통신 실패는 계정 변경의 증거가 아닙니다. ID와 저장 재시도 상태를 유지합니다.
          showError(snapshot.state, error);
      }
    } finally {
      checkingContext = false;
    }
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = undefined;
      scan();
    }, SCAN_DELAY);
  }

  function start() {
    document.addEventListener("click", handleSend, true);
    document.addEventListener("keydown", handleSendShortcut, true);
    setInterval(checkContext, CONTEXT_CHECK_INTERVAL);
    new MutationObserver(scheduleScan).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["contenteditable", "src"],
    });
    scan();
  }

  start();
})();
