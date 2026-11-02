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
      const inputs = root.querySelectorAll(
        'input[name="subjectbox"], input[name="subject"]',
      );
      if (inputs.length === 1) return inputs[0];
      if (inputs.length > 1) break;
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
    mount(editor, controls) {
      editor.parentNode.insertBefore(controls, editor);
    },
    remove(editor) {
      for (const img of images(editor)) img.remove();
      notify(editor);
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
