import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { host } from "../../host";

type Press = {
  id: number;
  x: number;
  y: number;
  span: number;
  axis?: "horizontal" | "vertical";
};

// Leave room for click jitter, but keep an upward drag possible at the physical screen edge.
const threshold = 5;

/** The window moves under the pointer, so client coordinates cannot measure a drag. */
export function useIslandDrag(span: number, stow: () => void, activate: () => void) {
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  function cancel() {
    if (press.current?.axis === "horizontal") host.dynamicIsland?.drag(null);
    press.current = null;
  }
  useLayoutEffect(() => cancel, []);

  function update(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const start = press.current;
    if (!start || event.pointerId !== start.id) return;
    const dx = event.screenX - start.x;
    const dy = event.screenY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= threshold)
      start.axis ??= Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
    if (start.axis === "horizontal")
      host.dynamicIsland?.drag({ delta: dx, span: start.span, commit });
    if (!commit) return;
    press.current = null;
    dragged.current = !!start.axis;
    if (start.axis === "vertical" && dy <= -threshold) stow();
  }

  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!event.isPrimary || event.button !== 0) return;
      dragged.current = false;
      event.currentTarget.setPointerCapture(event.pointerId);
      press.current = { id: event.pointerId, x: event.screenX, y: event.screenY, span };
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) { update(event, false); },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) { update(event, true); },
    onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
      if (event.pointerId === press.current?.id) cancel();
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      // Keyboard activation has no preceding pointer sequence.
      if (!event.detail || !dragged.current) activate();
    },
  };
}
