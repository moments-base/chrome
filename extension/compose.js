const editor = document.getElementById("message");
const files = new Map();
let savedRange;
document.addEventListener("selectionchange", () => {
  const selection = getSelection();
  if (
    selection.rangeCount &&
    editor.contains(selection.anchorNode) &&
    editor.contains(selection.focusNode)
  )
    savedRange = selection.getRangeAt(0).cloneRange();
});
function restoreSelection() {
  editor.focus();
  const selection = getSelection();
  selection.removeAllRanges();
  if (savedRange && editor.contains(savedRange.commonAncestorContainer))
    selection.addRange(savedRange);
  else {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.addRange(range);
  }
}
function insertNode(node) {
  restoreSelection();
  const range = getSelection().getRangeAt(0);
  range.deleteContents();
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  savedRange = range.cloneRange();
  editor.dispatchEvent(new Event("input"));
}
// Keep pasted content as text; imported images and links are inserted explicitly.
editor.addEventListener("paste", (event) => {
  event.preventDefault();
  insertNode(
    document.createTextNode(event.clipboardData.getData("text/plain")),
  );
});
editor.addEventListener("drop", (event) => event.preventDefault());
const toolButtons = [...document.querySelectorAll(".editor-tools button")];
for (const button of toolButtons) {
  const label = button.getAttribute("aria-label");
  if (["이모지", "더보기"].includes(label)) {
    button.remove();
    continue;
  }
  button.disabled = false;
  button.title = label;
  button.addEventListener("click", () => {
    if (label === "서식") {
      const bar = document.getElementById("format-bar");
      bar.hidden = !bar.hidden;
      button.setAttribute("aria-expanded", String(!bar.hidden));
    } else if (label === "파일 첨부")
      document.getElementById("file-input").click();
    else if (label === "이미지") document.getElementById("image-input").click();
    else if (label === "링크") {
      document.getElementById("link-text").value = savedRange?.toString() || "";
      document.getElementById("link-dialog").showModal();
    }
  });
}
document.querySelector(".editor-tools").setAttribute("aria-label", "작성 도구");
document.querySelectorAll("[data-command]").forEach((button) => {
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    restoreSelection();
    document.execCommand(button.dataset.command, false);
  });
});
function renderFiles() {
  const container = document.getElementById("attachments");
  container.replaceChildren();
  for (const [key, file] of files) {
    const chip = document.createElement("span");
    chip.textContent = `${file.name} (${Math.ceil(file.size / 1024)} KB) `;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${file.name} 첨부 제거`);
    remove.addEventListener("click", () => {
      files.delete(key);
      renderFiles();
    });
    chip.append(remove);
    container.append(chip);
  }
}
document.getElementById("file-input").addEventListener("change", (event) => {
  for (const file of event.target.files)
    files.set(`${file.name}:${file.size}:${file.lastModified}`, file);
  renderFiles();
  event.target.value = "";
});
document.getElementById("image-input").addEventListener("change", (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (
    !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(
      file.type,
    ) ||
    file.size > 10 * 1024 * 1024
  ) {
    document.getElementById("compose-status").textContent =
      "PNG, JPG, GIF, WebP 이미지(10MB 이하)를 선택해 주세요.";
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    const image = document.createElement("img");
    image.src = reader.result;
    image.alt = file.name;
    insertNode(image);
  });
  reader.readAsDataURL(file);
});
document
  .querySelectorAll("[data-close]")
  .forEach((button) =>
    button.addEventListener("click", () =>
      document.getElementById(button.dataset.close).close(),
    ),
  );
document.getElementById("link-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.getElementById("link-url");
  const url = new URL(input.value);
  if (!["http:", "https:"].includes(url.protocol)) {
    input.setCustomValidity("http 또는 https 주소를 입력하세요.");
    input.reportValidity();
    return;
  }
  const link = document.createElement("a");
  link.href = url.href;
  link.textContent = document.getElementById("link-text").value;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.getElementById("link-dialog").close();
  insertNode(link);
});
document
  .getElementById("link-url")
  .addEventListener("input", (event) => event.target.setCustomValidity(""));
const scheduleTime = document.getElementById("schedule-time");
let scheduleWasEdited = false;
function localDateTimeValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function nextDefaultSchedule(now = new Date()) {
  const candidate = new Date(now);
  candidate.setSeconds(0, 0);
  const day = candidate.getDay();
  const weekday = day >= 1 && day <= 5;

  if (weekday && candidate.getHours() < 10) {
    candidate.setHours(10, 0, 0, 0);
    return candidate;
  }
  if (weekday && candidate.getHours() < 14) {
    candidate.setHours(14, 0, 0, 0);
    return candidate;
  }

  do {
    candidate.setDate(candidate.getDate() + 1);
  } while (candidate.getDay() === 0 || candidate.getDay() === 6);
  candidate.setHours(10, 0, 0, 0);
  return candidate;
}
document.getElementById("schedule-open").addEventListener("click", () => {
  const now = new Date();
  scheduleTime.removeAttribute("min");
  scheduleTime.setCustomValidity("");
  if (!scheduleWasEdited)
    scheduleTime.value = localDateTimeValue(nextDefaultSchedule(now));
  document.getElementById("schedule-status").textContent = "";
  document.getElementById("schedule-zone").textContent =
    `시간대: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  document.getElementById("schedule-dialog").showModal();
});
scheduleTime.addEventListener("input", () => {
  scheduleWasEdited = true;
  scheduleTime.setCustomValidity("");
});
document.querySelectorAll("[data-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const row = document.getElementById(button.dataset.toggle);
    row.hidden = !row.hidden;
    button.setAttribute("aria-expanded", String(!row.hidden));
    if (!row.hidden) row.querySelector("input").focus();
  });
});
document.getElementById("message").addEventListener("input", (event) => {
  document.getElementById("character-count").textContent =
    `${event.target.textContent.length.toLocaleString()}자`;
});
document
  .getElementById("compose-form")
  .addEventListener("submit", (event) => event.preventDefault());
const sendButton = document.querySelector(".send-button");
const composeStatus = document.getElementById("compose-status");

function addressesFromInput(id) {
  const value = document.getElementById(id).value.trim();
  if (!value) return [];
  const addresses = value.split(/[\s,;]+/).filter(Boolean);
  const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  if (
    addresses.length > 100 ||
    addresses.some((address) => !email.test(address))
  )
    throw new Error(
      `${id === "cc" ? "참조" : "숨은참조"} 이메일 주소를 확인해 주세요.`,
    );
  return [
    ...new Map(
      addresses.map((address) => [address.toLowerCase(), address]),
    ).values(),
  ];
}

async function requestMail(type, body) {
  if (typeof chrome === "undefined" || !chrome.runtime?.id)
    throw new Error("확장 프로그램에서 작성창을 다시 열어 주세요.");
  const backendUrl = new URL(globalThis.CRM_CONFIG.API_BASE);
  if (backendUrl.protocol === "https:") {
    let granted;
    try {
      granted = await chrome.permissions.request({
        origins: [`${backendUrl.protocol}//${backendUrl.hostname}/*`],
      });
    } catch {
      throw new Error("전송을 계속하려면 접근을 허용해 주세요.");
    }
    if (!granted) throw new Error("전송을 계속하려면 접근을 허용해 주세요.");
  }
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, ...body });
  } catch {
    throw new Error(
      type === "SCHEDULE_MAIL"
        ? "예약 결과를 확인할 수 없습니다. 다시 예약하기 전에 예약 목록을 확인해 주세요."
        : "전송 결과를 확인할 수 없습니다. 다시 보내기 전에 Gmail 보낸편지함을 확인해 주세요.",
    );
  }
  if (!response?.ok)
    throw new Error(
      response?.error ||
        (type === "SCHEDULE_MAIL"
          ? "예약 결과를 확인할 수 없습니다. 다시 예약하기 전에 예약 목록을 확인해 주세요."
          : "전송 결과를 확인할 수 없습니다. 다시 보내기 전에 Gmail 보낸편지함을 확인해 주세요."),
    );
  return response.data;
}

function collectMail() {
  if (!globalThis.MomentsBaseRecipients.commit()) return null;
  const to = globalThis.MomentsBaseRecipients.getAll();
  const cc = addressesFromInput("cc");
  const bcc = addressesFromInput("bcc");
  const subject = document.getElementById("subject").value;
  if (!to.length) throw new Error("받는사람을 입력해 주세요.");
  if (to.length > 100)
    throw new Error("받는사람은 최대 100명까지 입력할 수 있습니다.");
  if (subject.length > 255)
    throw new Error("제목은 255자 이하로 입력해 주세요.");
  if (files.size || editor.querySelector("img"))
    throw new Error("첨부 파일과 본문 이미지는 아직 전송할 수 없습니다.");
  if (!editor.textContent.trim()) throw new Error("메일 본문을 입력해 주세요.");
  if (globalThis.MomentsBaseTracking.isEnabled())
    throw new Error(
      "추적 기능은 아직 전송에 적용되지 않습니다. 추적을 끄고 다시 시도해 주세요.",
    );
  return { to, cc, bcc, subject, bodyHtml: editor.innerHTML };
}

function clearComposer() {
  document.getElementById("compose-form").reset();
  editor.replaceChildren();
  files.clear();
  renderFiles();
  document.getElementById("character-count").textContent = "0자";
  setTrackingEnabled(false);
  scheduleWasEdited = false;
  scheduleTime.value = "";
}

sendButton.addEventListener("click", async () => {
  if (sendButton.disabled) return;
  composeStatus.textContent = "";
  try {
    const body = collectMail();
    if (!body) return;
    sendButton.disabled = true;
    document.getElementById("schedule-open").disabled = true;
    sendButton.textContent = "전송 중…";
    const result = await requestMail("SEND_MAIL", body);
    clearComposer();
    composeStatus.textContent = result.queued
      ? "전송 요청이 접수되었습니다."
      : "메일을 보냈습니다.";
  } catch (error) {
    composeStatus.textContent = error.message;
  } finally {
    sendButton.disabled = false;
    document.getElementById("schedule-open").disabled = false;
    sendButton.textContent = "보내기";
  }
});
document
  .getElementById("schedule-form")
  .addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sendButton.disabled) return;
    const scheduledAt = scheduleTime.value;
    composeStatus.textContent = "";
    const scheduleStatus = document.getElementById("schedule-status");
    scheduleStatus.textContent = "";
    const submit = document.querySelector(
      '#schedule-form button[type="submit"]',
    );
    try {
      const body = collectMail();
      if (!body) {
        scheduleStatus.textContent =
          document.getElementById("recipient-status").textContent;
        return;
      }
      sendButton.disabled = true;
      document.getElementById("schedule-open").disabled = true;
      submit.disabled = true;
      submit.textContent = "예약 중…";
      await requestMail("SCHEDULE_MAIL", { ...body, scheduledAt });
      clearComposer();
      document.getElementById("schedule-dialog").close();
      composeStatus.textContent = `${scheduledAt.replace("T", " ")} 발송 예약이 접수되었습니다.`;
    } catch (error) {
      scheduleStatus.textContent = error.message;
    } finally {
      sendButton.disabled = false;
      document.getElementById("schedule-open").disabled = false;
      submit.disabled = false;
      submit.textContent = "예약하기";
    }
  });
const trackingToggle = document.getElementById("tracking-toggle");
function setTrackingEnabled(enabled) {
  trackingToggle.setAttribute("aria-checked", String(enabled));
  trackingToggle.title = enabled
    ? "메일 열람 추적 비활성화"
    : "메일 열람 추적 활성화";
}
trackingToggle.addEventListener("click", () => {
  setTrackingEnabled(trackingToggle.getAttribute("aria-checked") !== "true");
});
globalThis.MomentsBaseTracking = Object.freeze({
  isEnabled: () => trackingToggle.getAttribute("aria-checked") === "true",
});
document.getElementById("discard").addEventListener("click", () => {
  if (sendButton.disabled) return;
  if (!window.confirm("작성한 내용을 지울까요?")) return;
  clearComposer();
  document.getElementById("compose-status").textContent = "";
  document.getElementById("to").focus();
});
if (new URLSearchParams(location.search).has("popup")) {
  document.documentElement.classList.add("popup-mode");
  document.getElementById("to").focus();
}
