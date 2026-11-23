(() => {
  const MENU_ID = "momentsbase-compose-menu";
  const DASHBOARD_NAV_ID = "momentsbase-dashboard-nav";
  const DASHBOARD_ID = "momentsbase-dashboard";
  let allowNativeCompose = false;

  function dashboardElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function findInboxLink() {
    return document.querySelector(
      'nav a[href$="#inbox"], [role="navigation"] a[href$="#inbox"]',
    );
  }

  function createDashboard() {
    const dashboard = dashboardElement("section", "momentsbase-dashboard");
    dashboard.id = DASHBOARD_ID;
    dashboard.hidden = true;
    dashboard.setAttribute("aria-label", "MomentsBase 대시보드");

    const header = dashboardElement("header", "momentsbase-dashboard-header");
    const heading = dashboardElement("div", "momentsbase-dashboard-heading");
    heading.append(
      dashboardElement("span", "momentsbase-dashboard-eyebrow", "MOMENTSBASE"),
      dashboardElement("h1", "", "캠페인 열람 성과"),
      dashboardElement("p", "", "열람률은 추적한 메일 중 한 번 이상 열람된 메일의 비율입니다."),
    );
    heading.querySelector("h1").tabIndex = -1;
    const close = dashboardElement("button", "momentsbase-dashboard-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "대시보드 닫기");
    close.addEventListener("click", hideDashboard);
    header.append(heading, close);

    const order = dashboardElement("select");
    order.setAttribute("aria-label", "캠페인 정렬");
    order.add(new Option("열람률 높은 순", "high"));
    order.add(new Option("열람률 낮은 순", "low"));
    const refresh = dashboardElement("button", "", "새로고침");
    refresh.type = "button";
    const controls = dashboardElement("div", "momentsbase-campaign-controls");
    controls.append(order, refresh);
    const list = dashboardElement("div", "momentsbase-campaign-list");
    list.setAttribute("aria-live", "polite");
    let campaigns = [];
    let version = 0;
    function render() {
      list.replaceChildren();
      const rate = (item) => item.openedCount / item.trackedCount;
      const sorted = [...campaigns].sort((a, b) => {
        if (!a.trackedCount || !b.trackedCount)
          return Number(!a.trackedCount) - Number(!b.trackedCount);
        return (rate(b) - rate(a)) * (order.value === "high" ? 1 : -1);
      });
      for (const item of sorted) {
        const row = dashboardElement("details", "momentsbase-campaign-row");
        const summary = dashboardElement("summary");
        const percent = item.trackedCount
          ? rate(item).toLocaleString("ko-KR", { style: "percent", maximumFractionDigits: 1 })
          : "측정 불가";
        summary.append(
          dashboardElement("strong", "", item.title || "(제목 없음)"),
          dashboardElement("b", "", percent),
          dashboardElement("small", "", `발송 ${item.sentCount}건 · 추적 ${item.trackedCount}건 · 열람 ${item.openedCount}건`),
          dashboardElement("small", "", item.sentAt
            ? `마지막 발송 · ${item.sentAt.replace("T", " ").slice(0, 16)}`
            : "발송 기록 없음"),
        );
        const body = dashboardElement("div", "momentsbase-campaign-body");
        row.append(summary, body);
        row.addEventListener("toggle", () => {
          if (!row.open || body.textContent) return;
          const template = document.createElement("template");
          template.innerHTML = item.content || "";
          template.content.querySelectorAll("style, script").forEach(node => node.remove());
          template.content.querySelectorAll("br, p, div, li").forEach(node => node.append("\n"));
          body.textContent = template.content.textContent.trim() || "(텍스트 본문 없음)";
        });
        list.append(row);
      }
      if (!sorted.length) list.textContent = "발송한 캠페인이 없습니다.";
    }
    async function load() {
      const request = ++version;
      order.disabled = true;
      list.textContent = "캠페인을 불러오는 중…";
      try {
        const result = await chrome.runtime.sendMessage({ type: "GET_CAMPAIGNS" });
        if (request !== version) return;
        if (!result?.ok) throw new Error(result?.error || "캠페인을 불러오지 못했습니다.");
        campaigns = result.data;
        render();
        order.disabled = false;
      } catch (error) {
        if (request === version) list.textContent = error.message;
      }
    }
    order.addEventListener("change", render);
    refresh.addEventListener("click", load);
    dashboard.addEventListener("dashboard-open", load);
    dashboard.append(header, controls, list);
    document.body.append(dashboard);
    return dashboard;
  }

  function hideDashboard() {
    const dashboard = document.getElementById(DASHBOARD_ID);
    if (dashboard) dashboard.hidden = true;
    document.getElementById(DASHBOARD_NAV_ID)?.classList.remove("is-active");
  }

  function openDashboard() {
    const dashboard = document.getElementById(DASHBOARD_ID) || createDashboard();
    const inbox = findInboxLink();
    const sidebarRight = inbox?.getBoundingClientRect().right || 232;
    dashboard.style.setProperty("--momentsbase-sidebar-right", `${sidebarRight}px`);
    dashboard.hidden = false;
    dashboard.dispatchEvent(new Event("dashboard-open"));
    document.getElementById(DASHBOARD_NAV_ID)?.classList.add("is-active");
    dashboard.querySelector("h1").focus();
  }

  function updateDashboardNav() {
    const inbox = findInboxLink();
    if (!inbox) return;
    const inboxRow = inbox.closest(".aim") || inbox.closest(".TN") || inbox.parentElement;
    if (!inboxRow?.parentElement) return;
    let nav = document.getElementById(DASHBOARD_NAV_ID);
    if (!nav) {
      nav = dashboardElement("button", "momentsbase-dashboard-nav");
      nav.id = DASHBOARD_NAV_ID;
      nav.type = "button";
      nav.title = "MomentsBase 대시보드";
      const icon = dashboardElement("span", "momentsbase-dashboard-nav-icon", "M");
      icon.setAttribute("aria-hidden", "true");
      nav.append(icon, dashboardElement("span", "", "MomentsBase 대시보드"));
      nav.addEventListener("click", openDashboard);
    }
    const dashboard = document.getElementById(DASHBOARD_ID);
    nav.classList.toggle("is-active", Boolean(dashboard && !dashboard.hidden));
    if (inboxRow.nextElementSibling !== nav)
      inboxRow.insertAdjacentElement("afterend", nav);
  }

  let dashboardNavUpdate;
  function scheduleDashboardNavUpdate() {
    if (dashboardNavUpdate) return;
    dashboardNavUpdate = setTimeout(() => {
      dashboardNavUpdate = undefined;
      updateDashboardNav();
    }, 100);
  }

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
    if (event.key === "Escape") {
      closeMenu();
      hideDashboard();
    }
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest?.('a[href*="#"]')) hideDashboard();
  });

  let sentMails = new Map();
  let badgeUpdate;
  let requestVersion = 0;
  const isSentFolder = () => /^#sent(?:\/|$)/.test(location.hash);

  function createSentBadge() {
    const label = document.createElement("span");
    label.className = "momentsbase-sent-badge";
    label.textContent = "MomentsBase";
    label.title = "MomentsBase로 보낸 메일";
    return label;
  }

  function createViewedBadge() {
    const label = document.createElement("span");
    label.className = "momentsbase-viewed-badge";
    label.textContent = "조회";
    return label;
  }

  function updateMailBadges(container, target, messageId, appendToTarget = false) {
    const matched = sentMails.has(messageId);
    let sentBadge = container.querySelector(".momentsbase-sent-badge");
    let viewedBadge = container.querySelector(".momentsbase-viewed-badge");
    if (!matched || !target) {
      sentBadge?.remove();
      viewedBadge?.remove();
      return;
    }
    if (!sentBadge) {
      sentBadge = createSentBadge();
      if (appendToTarget) target.append(sentBadge);
      else target.insertAdjacentElement("afterend", sentBadge);
    }
    if (Number(sentMails.get(messageId)) >= 1) {
      if (!viewedBadge) sentBadge.insertAdjacentElement("afterend", createViewedBadge());
    } else {
      viewedBadge?.remove();
    }
  }

  function updateSentBadges() {
    if (!isSentFolder()) {
      document.querySelectorAll(".momentsbase-sent-badge, .momentsbase-viewed-badge")
        .forEach((badge) => badge.remove());
      return;
    }
    for (const row of document.querySelectorAll("tr.zA")) {
      const messageId = row.querySelector("[data-legacy-last-message-id]")?.getAttribute("data-legacy-last-message-id");
      const subject = row.querySelector("td.xY .xT");
      updateMailBadges(row, subject, messageId, true);
    }
    for (const message of document.querySelectorAll("div[data-legacy-message-id]")) {
      const sender = message.querySelector(".gD");
      updateMailBadges(message, sender, message.getAttribute("data-legacy-message-id"));
    }
  }

  function scheduleBadgeUpdate() {
    if (badgeUpdate) return;
    badgeUpdate = setTimeout(() => {
      badgeUpdate = undefined;
      updateSentBadges();
    }, 100);
  }

  async function refreshSentIds() {
    if (!isSentFolder()) return;
    const version = ++requestVersion;
    try {
      const response = await chrome.runtime.sendMessage({ type: "GET_MOMENTSBASE_SENT_IDS" });
      if (version !== requestVersion || !isSentFolder() || !response?.ok) return;
      sentMails = new Map(response.data.map((mail) => [mail.id, mail.viewCount]));
      scheduleBadgeUpdate();
    } catch {
      // A reloaded extension cannot serve requests until Gmail is refreshed.
    }
  }

  window.addEventListener("hashchange", () => {
    hideDashboard();
    requestVersion++;
    scheduleBadgeUpdate();
    refreshSentIds();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.accessToken) refreshSentIds();
  });
  new MutationObserver(() => {
    scheduleBadgeUpdate();
    scheduleDashboardNavUpdate();
  }).observe(document.body, {
    childList: true,
    subtree: true,
  });
  setInterval(refreshSentIds, 30_000);
  updateDashboardNav();
  refreshSentIds();
})();
