class BrandDots extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    this.setAttribute("aria-hidden", "true");
    this.render();
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: inline-flex;
        }

        .dots {
          display: flex;
          align-items: center;
          gap: 5px;
        }

        .dot {
          width: 10px;
          height: 10px;
          border-radius: 50%;
        }

        .dot:nth-child(1) { background: var(--brand-deep, #224248); }
        .dot:nth-child(2) { background: var(--brand-cyan, #44a1a4); }
        .dot:nth-child(3) { background: var(--brand-amber, #ff9a00); }

      </style>
      <span class="dots">
        <span class="dot"></span>
        <span class="dot"></span>
        <span class="dot"></span>
      </span>
    `;
  }
}

customElements.define("brand-dots", BrandDots);
