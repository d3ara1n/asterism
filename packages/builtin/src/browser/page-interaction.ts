export const IME_BINDING = "__asterismBrowserIme";

export interface ImeAnchor {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Self-contained init script injected into every browser page to report the focused
 * editable element / caret bounding rect so the renderer can position its IME proxy.
 * Uses a CDP Runtime.addBinding callback (non-intrusive, works under strict page CSP).
 */
export const PAGE_INTERACTION_SCRIPT = `(() => {
  if (globalThis.__asterismInteractionInstalled) return;
  globalThis.__asterismInteractionInstalled = true;

  const IME_FN = ${JSON.stringify(IME_BINDING)};

  let lastImeKey = "";
  let imeRaf = 0;

  function isEditable(el) {
    if (!(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === "TEXTAREA") return !el.disabled && !el.readOnly;
    if (el.tagName === "INPUT") {
      if (el.disabled || el.readOnly) return false;
      const t = (el.getAttribute("type") || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"].includes(t);
    }
    return false;
  }

  function computeImeAnchor() {
    const el = document.activeElement;
    if (!isEditable(el)) {
      return { active: false, x: 0, y: 0, width: 0, height: 0 };
    }
    let rect = null;
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.isContentEditable) {
        const range = sel.getRangeAt(0).cloneRange();
        range.collapse(false);
        const rects = range.getClientRects();
        if (rects.length > 0 && rects[0].height > 0) {
          rect = rects[0];
        }
      }
    } catch {}
    if (!rect) {
      rect = el.getBoundingClientRect();
    }
    return {
      active: true,
      x: Math.max(0, Math.round(rect.left)),
      y: Math.max(0, Math.round(rect.top)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(16, Math.round(Math.min(rect.height || 20, 40))),
    };
  }

  function flushIme() {
    imeRaf = 0;
    const anchor = computeImeAnchor();
    const key = anchor.active ? anchor.x + "," + anchor.y + "," + anchor.width + "," + anchor.height : "0";
    if (key === lastImeKey) return;
    lastImeKey = key;
    const fn = globalThis[IME_FN];
    if (typeof fn === "function") {
      try { fn(JSON.stringify(anchor)); } catch {}
    }
  }

  function scheduleIme() {
    if (!imeRaf) imeRaf = requestAnimationFrame(flushIme);
  }

  window.addEventListener("focusin", scheduleIme, { capture: true, passive: true });
  window.addEventListener("focusout", scheduleIme, { capture: true, passive: true });
  window.addEventListener("input", scheduleIme, { capture: true, passive: true });
  window.addEventListener("scroll", scheduleIme, { capture: true, passive: true });
  document.addEventListener("selectionchange", scheduleIme, { passive: true });
})();`;
