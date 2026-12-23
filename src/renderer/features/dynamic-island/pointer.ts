import type { DynamicIslandBridge } from "@asterism-app/runtime/shared/dynamic-island";

/** Native transparency doesn't imply click-through. Chromium hit-tests the animated clip
 * and portaled controls; the empty document and app root belong to the window below. */
export function trackIslandPointer(desktop: DynamicIslandBridge) {
  const root = document.getElementById("root");
  let interactive = false;
  desktop.surface("passive");

  function route(target: EventTarget | null) {
    const hit = target instanceof Element && target !== root && target !== document.body && target !== document.documentElement;
    if (interactive === hit) return;
    interactive = hit;
    desktop.surface(hit ? "interactive" : "passive");
  }

  // Keep the original recipient throughout a text selection or scrollbar drag, even
  // when a captured pointer moves outside the mask. A release may target its captor.
  function move(event: MouseEvent) {
    if (!event.buttons) route(event.target);
  }
  function release(event: MouseEvent) {
    if (!event.buttons) route(document.elementFromPoint(event.clientX, event.clientY));
  }
  function leave(event: MouseEvent) {
    if (!event.buttons && !event.relatedTarget) route(null);
  }

  const scope = new AbortController();
  const options = { capture: true, signal: scope.signal };
  window.addEventListener("mousemove", move, options);
  window.addEventListener("mouseover", move, options);
  window.addEventListener("mouseup", release, options);
  window.addEventListener("mouseout", leave, options);
  return () => {
    scope.abort();
    desktop.surface("hidden");
  };
}
