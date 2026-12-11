import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { animate, useMotionValue, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import { cn } from "@asterism-app/ui/utils";
import { clampPeelCorner, computePeelGeometry, type PeelPoint } from "./sticker-peel-geometry";
import { easeOut } from "../weave/motion";

export interface StickerPeelProps {
  /** Outer square dimension of the sticker body in pixels. */
  size: number;
  /** Corner radius of the sticker body (any CSS length or percentage, e.g. `"22.45%"`). */
  radius?: string | number;
  /** Top sticker face. Rendered again softly blurred on the vinyl underside. */
  front: ReactNode;
  /** Recessed surface revealed as the sticker lifts away. */
  underneath: ReactNode;
  /** Controlled peeled state. */
  peeled: boolean;
  /** Called when the user peels past the release threshold or activates the sticker via keyboard. */
  onPeeledChange: (peeled: boolean) => void;
  /** Normalized progress threshold (0..1+) required to detach the sticker on release. Defaults to 0.52. */
  threshold?: number;
  /** Accessible label for the interactive sticker layer. */
  peelLabel: string;
  /** Optional class name for the sticker wrapper (sized to `size x size`). */
  className?: string;
}

const SNAP_SPRING = { type: "spring", stiffness: 420, damping: 28, mass: 0.7 } as const;
const PEEK_SPRING = { type: "spring", stiffness: 300, damping: 26, mass: 0.65 } as const;
const RESTICK_SPRING = { type: "spring", stiffness: 260, damping: 26, mass: 0.85 } as const;
const DRAG_LEVERAGE = 1.15;

/**
 * Interactive vinyl sticker control using exact three-layer corner-peel geometry:
 * a recessed backing, a crease-clipped front face, and a crease-reflected underside flap
 * with cylindrical specular shading and shape-conforming cast shadow.
 */
export function StickerPeel({
  size,
  radius = "22.45%",
  front,
  underneath,
  peeled,
  onPeeledChange,
  threshold = 0.52,
  peelLabel,
  className,
}: StickerPeelProps) {
  const reducedMotion = useReducedMotion() === true;
  const [dragging, setDragging] = useState(false);
  const [stickerVisible, setStickerVisible] = useState(!peeled);

  const rootRef = useRef<HTMLDivElement>(null);
  const stickerButtonRef = useRef<HTMLDivElement>(null);
  const frontLayerRef = useRef<HTMLDivElement>(null);
  const restingShadowRef = useRef<HTMLDivElement>(null);
  const frontCreaseRef = useRef<HTMLDivElement>(null);
  const backShadowWrapRef = useRef<HTMLDivElement>(null);
  const backFlapRef = useRef<HTMLDivElement>(null);
  const backSheenRef = useRef<HTMLDivElement>(null);

  const cornerX = useMotionValue(size);
  const cornerY = useMotionValue(0);
  const flapOpacity = useMotionValue(peeled ? 0 : 1);

  const animRef = useRef<AnimationPlaybackControls[]>([]);
  const hoveringRef = useRef(false);
  const draggingRef = useRef(false);
  const committingPeelRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);
  const prevPeeledRef = useRef(peeled);

  const stopAnimations = useCallback(() => {
    for (const control of animRef.current) control.stop();
    animRef.current = [];
  }, []);

  const applyGeometry = useCallback(() => {
    const geom = computePeelGeometry(size, { x: cornerX.get(), y: cornerY.get() });
    const frontEl = frontLayerRef.current;
    const restingShadowEl = restingShadowRef.current;
    const frontCreaseEl = frontCreaseRef.current;
    const backShadowEl = backShadowWrapRef.current;
    const backFlapEl = backFlapRef.current;
    const backSheenEl = backSheenRef.current;
    const currentOpacity = flapOpacity.get();

    if (frontEl) {
      frontEl.style.clipPath = geom.frontClipPath ?? "";
      frontEl.style.opacity = String(currentOpacity);
    }

    if (restingShadowEl) {
      const restFactor = Math.max(0, 1 - geom.progress * 1.45) * currentOpacity;
      restingShadowEl.style.opacity = restFactor.toFixed(3);
    }

    if (frontCreaseEl) {
      if (!geom.active) {
        frontCreaseEl.style.opacity = "0";
      } else {
        const depth = Math.min(24, Math.max(8, geom.peelDepth * 0.45));
        const strength = Math.min(1, geom.progress * 3.2) * currentOpacity;
        frontCreaseEl.style.opacity = strength.toFixed(3);
        frontCreaseEl.style.height = `${depth.toFixed(1)}px`;
        frontCreaseEl.style.transform = `translate(${geom.creaseMidpoint.x.toFixed(2)}px, ${geom.creaseMidpoint.y.toFixed(2)}px) translate(-50%, 0) rotate(${geom.frontShadowAngleDeg.toFixed(2)}deg)`;
      }
    }

    if (backShadowEl && backFlapEl && backSheenEl) {
      if (!geom.active || currentOpacity <= 0.005) {
        backShadowEl.style.visibility = "hidden";
        backShadowEl.style.opacity = "0";
      } else {
        const lift = Math.min(1, geom.progress * 2.2);
        const offsetX = (-1.5 - lift * 3.5).toFixed(2);
        const offsetY = (2 + lift * 6).toFixed(2);
        const blur = (3 + lift * 7).toFixed(2);
        const alpha = (0.18 + lift * 0.14).toFixed(3);

        backShadowEl.style.visibility = "visible";
        backShadowEl.style.opacity = String(currentOpacity);
        backShadowEl.style.filter = `drop-shadow(${offsetX}px ${offsetY}px ${blur}px rgb(0 0 0 / ${alpha}))`;

        backFlapEl.style.clipPath = geom.backClipPath;
        backFlapEl.style.transform = geom.backTransform;

        const sheenHeight = Math.max(18, geom.peelDepth + 14);
        backSheenEl.style.height = `${sheenHeight.toFixed(1)}px`;
        backSheenEl.style.transform = `translate(${geom.creaseMidpoint.x.toFixed(2)}px, ${geom.creaseMidpoint.y.toFixed(2)}px) translate(-50%, 0) rotate(${geom.backShadingAngleDeg.toFixed(2)}deg)`;
      }
    }
  }, [cornerX, cornerY, flapOpacity, size]);

  useLayoutEffect(() => {
    applyGeometry();
    const unsubX = cornerX.on("change", applyGeometry);
    const unsubY = cornerY.on("change", applyGeometry);
    const unsubOpacity = flapOpacity.on("change", applyGeometry);
    return () => {
      unsubX();
      unsubY();
      unsubOpacity();
    };
  }, [applyGeometry, cornerX, cornerY, flapOpacity]);

  useEffect(() => () => {
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
    stopAnimations();
  }, [stopAnimations]);

  // Animate peel-off detachment or re-sticking whenever `peeled` transitions.
  useEffect(() => {
    const wasPeeled = prevPeeledRef.current;
    prevPeeledRef.current = peeled;
    if (wasPeeled === peeled) return;

    committingPeelRef.current = false;
    stopAnimations();

    if (peeled) {
      if (reducedMotion) {
        flapOpacity.set(0);
        setStickerVisible(false);
        return;
      }
      const currentX = cornerX.get();
      const currentY = cornerY.get();
      // Always continue outward along the current peel vector so detachment never reverses mid-flight.
      const dirX = currentX < size - 2 ? currentX - size : -size;
      const dirY = currentY > 2 ? currentY : size;
      const currentDistance = Math.hypot(dirX, dirY);
      const mag = currentDistance || 1;
      const exitDistance = Math.max(size * 2.55, currentDistance + size * 0.9);
      const exitX = size + (dirX / mag) * exitDistance;
      const exitY = (dirY / mag) * exitDistance;

      const cx = animate(cornerX, exitX, { duration: 0.34, ease: easeOut });
      const cy = animate(cornerY, exitY, { duration: 0.34, ease: easeOut });
      const op = animate(flapOpacity, 0, { duration: 0.24, delay: 0.06, ease: easeOut });
      animRef.current = [cx, cy, op];
      void Promise.all([cx.finished, cy.finished, op.finished]).then(() => {
        if (prevPeeledRef.current) setStickerVisible(false);
      });
    } else {
      setStickerVisible(true);
      if (reducedMotion) {
        cornerX.set(size);
        cornerY.set(0);
        flapOpacity.set(1);
        return;
      }
      // Roll the sticker back down onto the backing from a peeled state.
      cornerX.set(-size * 0.25);
      cornerY.set(size * 1.25);
      flapOpacity.set(0);
      const cx = animate(cornerX, size, RESTICK_SPRING);
      const cy = animate(cornerY, 0, RESTICK_SPRING);
      const op = animate(flapOpacity, 1, { duration: 0.16, ease: easeOut });
      animRef.current = [cx, cy, op];
    }
  }, [cornerX, cornerY, flapOpacity, peeled, reducedMotion, size, stopAnimations]);

  const animateCornerTo = useCallback((target: PeelPoint, spring: typeof PEEK_SPRING | typeof SNAP_SPRING) => {
    stopAnimations();
    if (reducedMotion) {
      cornerX.set(target.x);
      cornerY.set(target.y);
      return;
    }
    animRef.current = [
      animate(cornerX, target.x, spring),
      animate(cornerY, target.y, spring),
    ];
  }, [cornerX, cornerY, reducedMotion, stopAnimations]);

  const peekTargetForPointer = useCallback((clientX: number, clientY: number): PeelPoint => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return { x: size - 18, y: 18 };
    // Closer to the top-right corner lifts slightly more, hinting naturally at where to grab.
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const cornerProximity = Math.max(0, Math.min(1, (relX + (1 - relY)) / 2));
    const lift = 14 + cornerProximity * 14;
    return { x: size - lift, y: lift * 0.92 };
  }, [size]);

  const isPointerInside = useCallback((clientX: number, clientY: number): boolean => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return false;
    return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
  }, []);

  const updateDragPosition = useCallback((clientX: number, clientY: number) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const raw = {
      x: origin.startX + (clientX - origin.pointerX) * DRAG_LEVERAGE,
      y: origin.startY + (clientY - origin.pointerY) * DRAG_LEVERAGE,
    };
    const clamped = clampPeelCorner(size, raw);
    const maxX = -size * 1.4;
    const maxY = size * 2.4;
    cornerX.set(Math.max(maxX, clamped.x));
    cornerY.set(Math.min(maxY, clamped.y));
  }, [cornerX, cornerY, size]);

  const finishDrag = useCallback((cancelled: boolean, releasePoint?: { clientX: number; clientY: number }) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    dragOriginRef.current = null;
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;

    const pointerId = activePointerIdRef.current;
    activePointerIdRef.current = null;
    setDragging(false);

    const geom = computePeelGeometry(size, { x: cornerX.get(), y: cornerY.get() });
    const shouldPeel = !cancelled && geom.progress >= threshold;
    if (shouldPeel) {
      // Mark before releasing pointer capture so a synchronous pointerleave cannot snap the corner back.
      committingPeelRef.current = true;
    }

    const button = stickerButtonRef.current;
    if (button && pointerId !== null && button.hasPointerCapture(pointerId)) {
      try { button.releasePointerCapture(pointerId); } catch { /* capture already released */ }
    }

    if (shouldPeel) {
      onPeeledChange(true);
      return;
    }

    const stillInside = !cancelled && releasePoint !== undefined && isPointerInside(releasePoint.clientX, releasePoint.clientY);
    hoveringRef.current = stillInside;
    if (stillInside && releasePoint) {
      animateCornerTo(peekTargetForPointer(releasePoint.clientX, releasePoint.clientY), SNAP_SPRING);
    } else {
      animateCornerTo({ x: size, y: 0 }, SNAP_SPRING);
    }
  }, [animateCornerTo, cornerX, cornerY, isPointerInside, onPeeledChange, peekTargetForPointer, size, threshold]);

  const handlePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (peeled || draggingRef.current || committingPeelRef.current) return;
    hoveringRef.current = true;
    animateCornerTo(peekTargetForPointer(event.clientX, event.clientY), PEEK_SPRING);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (peeled || draggingRef.current || committingPeelRef.current) return;
    if (hoveringRef.current) {
      animateCornerTo(peekTargetForPointer(event.clientX, event.clientY), PEEK_SPRING);
    }
  };

  const handlePointerLeave = () => {
    hoveringRef.current = false;
    if (peeled || draggingRef.current || committingPeelRef.current) return;
    animateCornerTo({ x: size, y: 0 }, SNAP_SPRING);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (peeled || committingPeelRef.current || event.button !== 0) return;
    event.preventDefault();
    stopAnimations();
    dragCleanupRef.current?.();

    const pointerId = event.pointerId;
    activePointerIdRef.current = pointerId;
    try { event.currentTarget.setPointerCapture(pointerId); } catch { /* window listeners cover the drag */ }

    draggingRef.current = true;
    setDragging(true);

    const startX = Math.min(size - 12, cornerX.get());
    const startY = Math.max(12, cornerY.get());
    cornerX.set(startX);
    cornerY.set(startY);
    dragOriginRef.current = { pointerX: event.clientX, pointerY: event.clientY, startX, startY };

    // Track the drag on `window` so releasing outside the icon or losing capture never strands the sticker.
    const onWindowMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      if (moveEvent.buttons === 0) {
        finishDrag(false, { clientX: moveEvent.clientX, clientY: moveEvent.clientY });
        return;
      }
      updateDragPosition(moveEvent.clientX, moveEvent.clientY);
    };
    const onWindowUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      finishDrag(false, { clientX: upEvent.clientX, clientY: upEvent.clientY });
    };
    const onWindowCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      finishDrag(true);
    };
    const onWindowBlur = () => finishDrag(false);

    window.addEventListener("pointermove", onWindowMove, true);
    window.addEventListener("pointerup", onWindowUp, true);
    window.addEventListener("pointercancel", onWindowCancel, true);
    window.addEventListener("blur", onWindowBlur);
    dragCleanupRef.current = () => {
      window.removeEventListener("pointermove", onWindowMove, true);
      window.removeEventListener("pointerup", onWindowUp, true);
      window.removeEventListener("pointercancel", onWindowCancel, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  };

  const handleLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || event.pointerId !== activePointerIdRef.current) return;
    // If capture drops while the button is already released (e.g. outside the window), finalize cleanly.
    if (event.buttons === 0) {
      finishDrag(false, { clientX: event.clientX, clientY: event.clientY });
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (peeled || committingPeelRef.current) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      committingPeelRef.current = true;
      onPeeledChange(true);
    }
  };

  const handleFocus = () => {
    if (peeled || draggingRef.current || committingPeelRef.current) return;
    animateCornerTo({ x: size - 20, y: 18 }, PEEK_SPRING);
  };

  const handleBlur = () => {
    if (peeled || draggingRef.current || committingPeelRef.current || hoveringRef.current) return;
    animateCornerTo({ x: size, y: 0 }, SNAP_SPRING);
  };

  const radiusStyle = { borderRadius: radius };

  return (
    <div
      ref={rootRef}
      className={cn("relative select-none", className)}
      style={{ width: size, height: size }}
    >
      {/* Layer 1: Underneath surface (always stays recessed behind the sticker). */}
      <div className="absolute inset-0 overflow-hidden" style={radiusStyle}>
        {underneath}
      </div>

      {/* Interactive vinyl sticker layers (front + resting drop shadow + reflected curled back). */}
      {stickerVisible && (
        <div
          ref={stickerButtonRef}
          role="button"
          tabIndex={peeled ? -1 : 0}
          aria-label={peelLabel}
          onPointerEnter={handlePointerEnter}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onLostPointerCapture={handleLostPointerCapture}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          onBlur={handleBlur}
          className={cn(
            "absolute inset-0 touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            peeled ? "pointer-events-none" : dragging ? "cursor-grabbing" : "cursor-grab",
          )}
          style={radiusStyle}
        >
          {/* Resting app-icon shadow that softens away as the sticker lifts off. */}
          <div
            ref={restingShadowRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              ...radiusStyle,
              boxShadow: "0 4px 12px -2px rgb(18 39 31 / 0.22), 0 1px 3px 0 rgb(18 39 31 / 0.12)",
            }}
          />

          {/* Layer 2: Remaining front sticker surface, clipped along the live crease. */}
          <div
            ref={frontLayerRef}
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={radiusStyle}
          >
            {front}
            {/* Subtle cast shadow along the crease onto the unpeeled front surface. */}
            <div
              ref={frontCreaseRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 opacity-0"
              style={{
                width: size * 2.6,
                transformOrigin: "50% 0%",
                background:
                  "linear-gradient(180deg, rgb(0 0 0 / 0.2) 0%, rgb(0 0 0 / 0.06) 45%, rgb(0 0 0 / 0) 100%)",
              }}
            />
          </div>

          {/* Layer 3: Reflected underside of the peeled flap + shape-conforming drop shadow. */}
          <div
            ref={backShadowWrapRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ visibility: "hidden", opacity: 0 }}
          >
            <div
              ref={backFlapRef}
              className="absolute inset-0 overflow-hidden bg-[#f4f6ec] dark:bg-[#2a3b34]"
              style={{ ...radiusStyle, transformOrigin: "0 0" }}
            >
              {/* Faint ghosted bleed-through of the front artwork on the vinyl underside. */}
              <div className="pointer-events-none absolute inset-0 opacity-[0.14] saturate-50 dark:opacity-[0.18]">
                {front}
              </div>

              {/* Satin vinyl cylindrical curl shading & specular highlight ridge along the crease. */}
              <div
                ref={backSheenRef}
                className="pointer-events-none absolute top-0 left-0 [--peel-glint:rgb(255_255_255/0.68)] [--peel-trough:rgb(0_0_0/0.16)] dark:[--peel-glint:rgb(255_255_255/0.30)] dark:[--peel-trough:rgb(0_0_0/0.34)]"
                style={{
                  width: size * 2.6,
                  transformOrigin: "50% 0%",
                  background:
                    "linear-gradient(180deg, var(--peel-trough) 0%, var(--peel-glint) 22%, rgb(255 255 255 / 0.08) 55%, rgb(0 0 0 / 0.08) 100%)",
                }}
              />

              {/* Crisp inner rim around the curled squircle edge. */}
              <div
                className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-black/10 dark:ring-white/15"
                style={radiusStyle}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
