import { reduced } from "./motion";

/**
 * Writes the pointer position inside `el` to `--gx` and `--gy` as percentages while the pointer moves over `area`
 * (the element itself by default), so CSS can light or shift the surface under the pointer. Positions are clamped to
 * the element. Without hover or with reduced motion nothing is written and the CSS fallbacks hold.
 */
export function trackPointer(el: HTMLElement, { area = el }: { area?: HTMLElement } = {}) {
  if (reduced || !matchMedia("(hover: hover)").matches) return;
  const clamp = (v: number) => Math.min(100, Math.max(0, v));
  area.addEventListener("pointermove", event => {
    const box = el.getBoundingClientRect();
    el.style.setProperty("--gx", `${clamp(((event.clientX - box.left) / box.width) * 100)}%`);
    el.style.setProperty("--gy", `${clamp(((event.clientY - box.top) / box.height) * 100)}%`);
  });
}
