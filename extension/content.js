(() => {
  const MENU_ID = "momentsbase-compose-menu";
  let allowNativeCompose = false;

  function openMomentsBaseCompose() {
    let composeUrl;
    try {
      if (!chrome.runtime?.id) throw new Error("EXTENSION_RELOADED");
      composeUrl = chrome.runtime.getURL("compose.html?popup=1");
    } catch {
      closeMenu();
      window.alert(
        "MomentsBase 확장 프로그램이 다시 로드되었습니다. 작성 중인 내용을 보관한 뒤 Gmail 페이지를 새로고침해 주세요.",
      );
      return;
    }
    const existing = document.getElementById("momentsbase-compose-popup");
    if (existing) {
      existing.hidden = false;
      existing.classList.remove("is-minimized");
      existing.querySelector("iframe").focus();
      return;
    }
    const popup = document.createElement("section");
    popup.id = "momentsbase-compose-popup";
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "MomentsBase 새 메시지");
    const header = document.createElement("div");
    header.className = "momentsbase-popup-header";
    const title = document.createElement("span");
    title.textContent = "새 메일";
    title.title = "MomentsBase Mail Service";
    const actions = document.createElement("div");
    actions.className = "momentsbase-window-actions";
    const minimize = document.createElement("button");
    minimize.type = "button";
    minimize.textContent = "−";
    minimize.setAttribute("aria-label", "최소화 또는 복원");
    minimize.addEventListener("click", () =>
      popup.classList.toggle("is-minimized"),
    );
    const expand = document.createElement("button");
    expand.type = "button";
    expand.textContent = "⤢";
    expand.setAttribute("aria-label", "확대 또는 원래 크기로");
    expand.addEventListener("click", () => {
      popup.classList.remove("is-minimized");
      popup.classList.toggle("is-expanded");
    });
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "작성창 닫기");
    const frame = document.createElement("iframe");
    frame.src = composeUrl;
    frame.title = "MomentsBase 메일 작성";
    close.addEventListener("click", () => {
      popup.hidden = true;
    });
    actions.append(minimize, expand, close);
    header.append(title, actions);
    popup.append(header, frame);
    document.body.append(popup);
    frame.focus();
  }

  function findComposeButton() {
    return document.querySelector('[gh="cm"]');
  }

  function closeMenu() {
    document.getElementById(MENU_ID)?.remove();
  }

  function openGmailCompose(composeButton) {
    closeMenu();
    allowNativeCompose = true;
    try {
      composeButton.click();
    } finally {
      allowNativeCompose = false;
    }
  }

  function createChoice(label, type, composeButton) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "momentsbase-compose-choice";
    button.dataset.type = type;
    button.textContent = label;
    button.addEventListener("click", () => {
      if (type === "momentsbase") {
        closeMenu();
        openMomentsBaseCompose();
        return;
      }
      openGmailCompose(composeButton);
    });
    return button;
  }

  function openMenu(composeButton) {
    const existingMenu = document.getElementById(MENU_ID);
    if (existingMenu) {
      closeMenu();
      return;
    }

    const composeContainer = composeButton.parentElement;
    if (!composeContainer) return;

    const menu = document.createElement("div");
    menu.id = MENU_ID;
    menu.className = "momentsbase-compose-menu";
    menu.setAttribute("role", "menu");
    menu.append(
      createChoice("Gmail로 전송", "gmail", composeButton),
      createChoice("MomentsBase로 전송", "momentsbase", composeButton),
    );
    composeContainer.insertAdjacentElement("afterend", menu);
    menu.querySelector("button")?.focus();
  }

  document.addEventListener(
    "click",
    (event) => {
      const composeButton = event.target.closest?.('[gh="cm"]');
      if (composeButton) {
        if (allowNativeCompose) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        openMenu(composeButton);
        return;
      }

      if (!event.target.closest?.(`#${MENU_ID}`)) closeMenu();
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
  });
})();
