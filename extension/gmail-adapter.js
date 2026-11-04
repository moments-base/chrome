// Gmail의 비공식 DOM 선택자는 이 어댑터에서만 관리합니다.
(() => {
  const selector =
    '[contenteditable="true"][g_editable="true"], .Am.Al.editable[contenteditable="true"], [contenteditable="true"][role="textbox"][aria-multiline="true"]';
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function trackingId(raw) {
    try {
      let url = new URL(raw);
      if (
        url.protocol === "https:" &&
        /(^|\.)googleusercontent\.com$/.test(url.hostname) &&
        url.hash
      )
        url = new URL(decodeURIComponent(url.hash.slice(1)));
      const prefix = "/api/mail/tracking-images/";
      if (
        url.origin === CRM_CONFIG.API_BASE &&
        !url.search &&
        !url.hash &&
        !url.username &&
        !url.password &&
        url.pathname.startsWith(prefix) &&
        uuid.test(url.pathname.slice(prefix.length))
      )
        return url.pathname.slice(prefix.length);
    } catch {}
    return null;
  }
  function images(editor) {
    return [...editor.querySelectorAll("img")].filter((img) =>
      trackingId(img.getAttribute("src")),
    );
  }
  function subjectFor(editor) {
    // 다른 작성창/메일함의 제목으로 대체하지 않습니다. 답장 제목을 찾지 못하면 명시적으로 중지합니다.
    for (
      let root = editor.parentElement;
      root && root !== document.body;
      root = root.parentElement
    ) {
      if (
        [...root.querySelectorAll(selector)].some(
          (other) => other !== editor && !editor.contains(other),
        )
      )
        break;
      // Gmail은 편집용 제목과 내부용 제목을 함께 둘 수 있습니다.
      // 사용자 입력을 받는 subjectbox를 우선하고, 없을 때만 subject를 사용합니다.
      const subjectBoxes = root.querySelectorAll('input[name="subjectbox"]');
      if (subjectBoxes.length === 1) return subjectBoxes[0];
      if (subjectBoxes.length > 1) break;
      const subjects = root.querySelectorAll('input[name="subject"]');
      if (subjects.length === 1) return subjects[0];
      if (subjects.length > 1) break;
    }
    throw new Error("COMPOSE_UNSUPPORTED");
  }
  function plainText(editor) {
    let text = "";
    const block = /^(DIV|P|LI|BLOCKQUOTE|PRE|H[1-6]|TR)$/;
    function visit(node) {
      if (node.nodeType === 3) {
        text += node.nodeValue;
        return;
      }
      if (
        node.nodeType !== 1 ||
        node.matches("img,script,style,.crm-tracking-controls,[hidden]")
      )
        return;
      if (node.tagName === "BR") {
        text += "\n";
        return;
      }
      const isBlock = block.test(node.tagName);
      if (isBlock && text && !text.endsWith("\n")) text += "\n";
      for (const child of node.childNodes) visit(child);
      if (isBlock && !text.endsWith("\n")) text += "\n";
    }
    for (const child of editor.childNodes) visit(child);
    return text.replace(/\n$/, "").replaceAll("\u00a0", " ");
  }
  function notify(editor) {
    editor.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: null,
      }),
    );
  }
  function composeRootFor(editor) {
    for (
      let root = editor.parentElement;
      root && root !== document.body;
      root = root.parentElement
    ) {
      const sendButtons = [
        ...new Set(
          [...root.querySelectorAll('[role="button"], button')]
            .map(isSendButton)
            .filter(Boolean),
        ),
      ];
      if (sendButtons.length === 1) return root;
      if (sendButtons.length > 1) break;
    }
    return null;
  }
  function moreOptionsFor(editor) {
    const root = composeRootFor(editor);
    if (!root) return null;
    const candidates = root.querySelectorAll(
      '[command="+more"], [role="button"][aria-label], [role="button"][data-tooltip]',
    );
    return (
      [...candidates].find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        if (candidate.getAttribute("command") === "+more") return true;
        const label = [
          candidate.getAttribute("aria-label"),
          candidate.getAttribute("data-tooltip"),
        ]
          .filter(Boolean)
          .join(" ");
        return /(?:^|\s)(?:옵션 더보기|more options)(?:$|\s)/i.test(label);
      }) || null
    );
  }
  function belongsToCompose(editor, node) {
    for (
      let root = editor.parentElement;
      root && root !== document.body;
      root = root.parentElement
    ) {
      if (
        [...root.querySelectorAll(selector)].some(
          (other) => other !== editor && !editor.contains(other),
        )
      )
        break;
      if (root.contains(node)) return true;
    }
    return false;
  }
  function recipientInputFor(editor) {
    const recipientSelector = [
      'textarea[name="to"]',
      'input[name="to"]',
      'textarea[aria-label^="받는 사람"]',
      'input[aria-label^="받는 사람"]',
      'textarea[aria-label^="받는사람"]',
      'input[aria-label^="받는사람"]',
      'textarea[aria-label^="수신자"]',
      'input[aria-label^="수신자"]',
      'textarea[aria-label^="To"]',
      'input[aria-label^="To"]',
    ].join(",");
    for (
      let root = editor.parentElement;
      root && root !== document.body;
      root = root.parentElement
    ) {
      if (
        [...root.querySelectorAll(selector)].some(
          (other) => other !== editor && !editor.contains(other),
        )
      )
        break;
      const input = root.querySelector(recipientSelector);
      if (input) return input;
    }
    return null;
  }
  function openRecipientInput(editor) {
    const existing = recipientInputFor(editor);
    if (existing) return existing;
    for (
      let root = editor.parentElement;
      root && root !== document.body;
      root = root.parentElement
    ) {
      if (
        [...root.querySelectorAll(selector)].some(
          (other) => other !== editor && !editor.contains(other),
        )
      )
        break;
      const trigger = [...root.querySelectorAll('[role="button"], button')].find(
        (candidate) => {
          const labels = [
            candidate.getAttribute("aria-label"),
            candidate.getAttribute("data-tooltip"),
            candidate.getAttribute("title"),
            candidate.textContent,
          ];
          return labels.some((label) =>
            /^(?:받는\s*사람|수신자|to)$/i.test(
              label?.replace(/\s+/g, " ").trim() || "",
            ),
          );
        },
      );
      if (trigger) {
        trigger.click();
        return recipientInputFor(editor);
      }
    }
    return null;
  }
  function setInputValue(input, value) {
    const prototype =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, value);
    input.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: value,
      }),
    );
  }
  function isSendButton(target) {
    const element =
      target instanceof Element ? target : target?.parentElement || null;
    const button = element?.closest('[role="button"], button');
    if (!button) return null;
    if (button.classList.contains("aoO")) return button;
    const labels = [
      button.getAttribute("aria-label"),
      button.getAttribute("data-tooltip"),
      button.getAttribute("title"),
      button.textContent,
    ];
    return labels.some((label) => {
      const normalized = label?.replace(/\p{Cf}/gu, "").trim();
      return /^(?:보내기|send)(?:\s*[（(].*[）)])?$/i.test(normalized || "");
    })
      ? button
      : null;
  }
  globalThis.CRM_GMAIL = Object.freeze({
    editors: () =>
      [...document.querySelectorAll(selector)].filter(
        (el) => !el.parentElement?.closest(selector),
      ),
    trackingId: (editor) => {
      const ids = [
        ...new Set(
          images(editor).map((img) => trackingId(img.getAttribute("src"))),
        ),
      ];
      if (ids.length > 1) throw new Error("DRAFT_NOT_LINKED");
      return ids[0] || null;
    },
    hasTracking: (editor) => images(editor).length > 0,
    read(editor) {
      if (!editor.isConnected) throw new Error("COMPOSE_CLOSED");
      const title = subjectFor(editor).value;
      if (title.length > 255) throw new Error("INVALID_MAIL_CONTENT");
      return { title, content: plainText(editor) };
    },
    isEdit(editor, target) {
      if (editor.contains(target)) return true;
      try {
        return subjectFor(editor) === target;
      } catch {
        return false;
      }
    },
    isSend(editor, target) {
      const button = isSendButton(target);
      return Boolean(button && belongsToCompose(editor, button));
    },
    mount(editor, controls) {
      const moreOptions = moreOptionsFor(editor);
      if (moreOptions) {
        if (
          controls.parentNode !== moreOptions.parentNode ||
          controls.nextElementSibling !== moreOptions
        )
          moreOptions.parentNode.insertBefore(controls, moreOptions);
        return;
      }
      if (
        controls.parentNode !== editor.parentNode ||
        controls.previousElementSibling !== editor
      )
        editor.parentNode.insertBefore(controls, editor.nextSibling);
    },
    remove(editor) {
      for (const img of images(editor)) img.remove();
      notify(editor);
    },
    addRecipients(editor, emails) {
      if (!editor.isConnected) throw new Error("COMPOSE_CLOSED");
      const input = openRecipientInput(editor);
      if (!input) throw new Error("RECIPIENT_INPUT_NOT_FOUND");
      input.focus();
      const pending = input.value.trim();
      setInputValue(
        input,
        [pending, emails.join(", ")].filter(Boolean).join(", "),
      );
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        }),
      );
      input.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
        }),
      );
      return emails.length;
    },
    insert(editor, imageUrl) {
      if (!editor.isConnected) throw new Error("COMPOSE_CLOSED");
      if (editor.getAttribute("contenteditable") !== "true")
        throw new Error("INSERT_FAILED");
      if (!trackingId(imageUrl)) throw new Error("INVALID_IMAGE_URL");
      const img = document.createElement("img");
      img.width = 1;
      img.height = 1;
      img.alt = "";
      img.src = imageUrl;
      img.setAttribute("referrerpolicy", "no-referrer");
      img.style.cssText = "width:1px;height:1px;border:0;";
      editor.append(img);
      notify(editor);
      if (!editor.contains(img)) throw new Error("INSERT_FAILED");
    },
  });
})();
