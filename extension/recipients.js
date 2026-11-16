(() => {
  const recipients = new Map();
  const input = document.getElementById("to");
  const picker = document.getElementById("recipient-excel");
  const button = document.getElementById("bulk-import");
  const status = document.getElementById("recipient-status");
  const panel = document.getElementById("recipient-panel");
  let generation = 0;
  const pattern =
    /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi;
  function extract(value, result) {
    if (typeof value === "string") {
      for (const match of value.matchAll(pattern)) {
        const email = match[0];
        const local = email.split("@")[0];
        if (
          email.length > 254 ||
          local.length > 64 ||
          local.startsWith(".") ||
          local.endsWith(".") ||
          local.includes("..")
        )
          continue;
        result.set(email.toLowerCase(), email);
      }
    } else if (Array.isArray(value))
      value.forEach((item) => extract(item, result));
    else if (value && Array.isArray(value.data)) extract(value.data, result);
  }
  function render() {
    panel.hidden = recipients.size === 0;
    document.getElementById("recipient-summary").textContent =
      `수신자 ${recipients.size.toLocaleString()}명 · 목록 보기`;
    const list = document.getElementById("recipient-list");
    list.replaceChildren();
    for (const [key, email] of recipients) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = email;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `${email} 삭제`);
      remove.addEventListener("click", () => {
        recipients.delete(key);
        render();
      });
      item.append(label, remove);
      list.append(item);
    }
  }
  function add(values) {
    let count = 0;
    for (const [key, email] of values) {
      if (!recipients.has(key)) {
        recipients.set(key, email);
        count++;
      }
    }
    render();
    return count;
  }
  function commitInput() {
    if (!input.value.trim()) return true;
    const values = new Map();
    const exactEmail = new RegExp(`^(?:${pattern.source})$`, "i");
    const entries = input.value
      .trim()
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (entries.some((entry) => !exactEmail.test(entry))) {
      status.textContent = "올바른 이메일 주소를 입력해 주세요.";
      return false;
    }
    extract(input.value, values);
    if (!values.size) {
      status.textContent = "올바른 이메일 주소를 입력해 주세요.";
      return false;
    }
    add(values);
    input.value = "";
    status.textContent = "";
    return true;
  }
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (["Enter", ",", ";"].includes(event.key)) {
      event.preventDefault();
      commitInput();
    }
  });
  input.addEventListener("blur", commitInput);
  button.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      status.textContent =
        ".xlsx 파일을 선택해 주세요. .xls 파일은 .xlsx로 저장 후 등록할 수 있습니다.";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      status.textContent = "엑셀 파일은 10MB 이하로 선택해 주세요.";
      return;
    }
    const current = ++generation;
    button.disabled = true;
    status.textContent = "엑셀에서 이메일을 추출하는 중…";
    try {
      const workbook = await globalThis.readXlsxFile(file);
      if (current !== generation) return;
      const values = new Map();
      extract(workbook, values);
      if (!values.size) {
        status.textContent = "엑셀에서 이메일 주소를 찾지 못했습니다.";
        return;
      }
      const added = add(values);
      status.textContent = `${added}명 추가 · 기존 중복 ${values.size - added}명 제외 · 총 ${recipients.size}명`;
    } catch {
      if (current === generation)
        status.textContent =
          "엑셀을 읽지 못했습니다. 손상되거나 암호화된 파일인지 확인해 주세요.";
    } finally {
      if (current === generation) button.disabled = false;
    }
  });
  document.getElementById("compose-form").addEventListener("reset", () => {
    generation++;
    recipients.clear();
    button.disabled = false;
    status.textContent = "";
    render();
  });
  globalThis.MomentsBaseRecipients = Object.freeze({
    commit: commitInput,
    getAll: () => [...recipients.values()],
  });
})();
