import { useRef, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { BrandMark } from "@asterism-app/ui/ui/brand-mark";
import { Button } from "@asterism-app/ui/ui/button";
import appIcon from "../../../../assets/icon/asterism.svg";
import darkAppIcon from "../../../../assets/icon/asterism-dark.svg";
import { applicationVersion } from "@asterism-app/runtime/shared/application";
import { settingsMessages } from "../../messages/settings";
import { useI18n } from "../../shared/i18n";
import { Fold, FoldPresence } from "../../shared/fold";
import { StickerPeel } from "../../shared/ui/StickerPeel";
import { easeOut } from "../../shared/weave/motion";

/**
 * The Asterism SVG canvas is 1024x1024 with the squircle body occupying 824x824 centered (inset 100px, rx 185).
 * Cropping the sticker to the 824x824 body aligns the peeled corner crease with the visible icon edge.
 */
const STICKER_BODY_PX = 78;
const STICKER_RADIUS = "22.45%";

const SCREW_POSITIONS = [
  { className: "top-2 left-2", angle: 28 },
  { className: "top-2 right-2", angle: -42 },
  { className: "bottom-2 left-2", angle: 64 },
  { className: "bottom-2 right-2", angle: -18 },
] as const;

export function AboutIconSticker({
  peeled,
  onPeeledChange,
}: {
  peeled: boolean;
  onPeeledChange: (peeled: boolean) => void;
}) {
  const i18n = useI18n();

  const iconFace = (
    <div className="relative size-full">
      <img
        src={appIcon}
        alt=""
        draggable={false}
        className="pointer-events-none absolute -inset-[12.14%] size-[124.27%] max-w-none select-none dark:hidden"
      />
      <img
        src={darkAppIcon}
        alt=""
        draggable={false}
        className="pointer-events-none absolute -inset-[12.14%] hidden size-[124.27%] max-w-none select-none dark:block"
      />
    </div>
  );

  return (
    <div className="flex size-24 items-center justify-center">
      <StickerPeel
        size={STICKER_BODY_PX}
        radius={STICKER_RADIUS}
        front={iconFace}
        underneath={<BrushedMetalPlate revealed={peeled} />}
        peeled={peeled}
        onPeeledChange={onPeeledChange}
        peelLabel={i18n.text(settingsMessages.aboutStickerPeelLabel)}
      />
    </div>
  );
}

/** Machined anodized-metal nameplate riveted inside the recessed icon pocket. */
function BrushedMetalPlate({ revealed }: { revealed: boolean }) {
  const reducedMotion = useReducedMotion() === true;
  const plateRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = plateRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty("--sheen-x", `${x.toFixed(1)}%`);
    el.style.setProperty("--sheen-y", `${y.toFixed(1)}%`);
    el.style.setProperty("--sheen-opacity", "1");
  };

  const handlePointerLeave = () => {
    plateRef.current?.style.setProperty("--sheen-opacity", "0");
  };

  return (
    <div
      ref={plateRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={[
        "relative flex size-full flex-col items-center justify-between overflow-hidden rounded-[inherit] px-2 py-2.5 select-none",
        "bg-[linear-gradient(148deg,#e3e7ea_0%,#c7cfd5_34%,#eff2f4_56%,#b7c0c7_100%)]",
        "dark:bg-[linear-gradient(148deg,#3e454b_0%,#262b2f_36%,#4b535a_58%,#1e2226_100%)]",
        "shadow-[inset_0_2px_5px_rgb(0_0_0/0.26),inset_0_-1px_1px_rgb(255_255_255/0.75)]",
        "dark:shadow-[inset_0_2px_6px_rgb(0_0_0/0.72),inset_0_-1px_1px_rgb(255_255_255/0.14)]",
        "[--sheen-x:50%] [--sheen-y:50%] [--sheen-opacity:0]",
      ].join(" ")}
    >
      {/* Fine horizontal brushed-metal micro-grain. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35 dark:opacity-25"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, rgb(255 255 255 / 0.22) 0px, rgb(255 255 255 / 0.22) 1px, rgb(0 0 0 / 0.08) 1px, rgb(0 0 0 / 0.08) 2px)",
        }}
      />

      {/* Pointer-reactive metallic specular reflection. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: "var(--sheen-opacity)",
          background:
            "radial-gradient(circle 42px at var(--sheen-x) var(--sheen-y), rgb(255 255 255 / 0.55) 0%, rgb(255 255 255 / 0.12) 45%, transparent 75%)",
        }}
      />

      {/* One-shot diagonal glint across the metal surface when first revealed. */}
      {revealed && !reducedMotion && (
        <motion.div
          aria-hidden="true"
          initial={{ x: "-130%" }}
          animate={{ x: "160%" }}
          transition={{ duration: 0.72, delay: 0.14, ease: easeOut }}
          className="pointer-events-none absolute -inset-y-4 w-10 rotate-24 bg-gradient-to-r from-transparent via-white/55 to-transparent dark:via-white/25"
        />
      )}

      {/* Recessed machined border. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/15 dark:ring-white/10"
      />

      {/* Four miniature slotted screws. */}
      {SCREW_POSITIONS.map((screw, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={`pointer-events-none absolute size-[5px] rounded-full bg-[#a8b1b8] shadow-[inset_0_0.75px_1px_rgb(0_0_0/0.45),0_0.5px_0_rgb(255_255_255/0.75)] dark:bg-[#1e2226] dark:shadow-[inset_0_0.75px_1px_rgb(0_0_0/0.85),0_0.5px_0_rgb(255_255_255/0.16)] ${screw.className}`}
        >
          <span
            className="absolute inset-x-[0.5px] top-1/2 h-[0.75px] -translate-y-1/2 bg-black/45 dark:bg-black/75"
            style={{ transform: `rotate(${screw.angle}deg)` }}
          />
        </span>
      ))}

      {/* Laser-etched top stamp, brand constellation, and bottom stamp. */}
      <span className="relative font-mono text-[6px] font-semibold tracking-[0.18em] text-[#4c565e] [text-shadow:0_0.75px_0_rgb(255_255_255/0.7)] dark:text-[#a8b2ba] dark:[text-shadow:0_-0.75px_0_rgb(0_0_0/0.75)]">
        ASTERISM
      </span>

      <BrandMark
        aria-hidden="true"
        className="relative size-6 text-[#3f4a52] [filter:drop-shadow(0_0.75px_0_rgb(255_255_255/0.72))] dark:text-[#c2cbd2] dark:[filter:drop-shadow(0_-0.75px_0_rgb(0_0_0/0.8))]"
      />

      <span className="relative font-mono text-[6px] font-semibold tracking-[0.18em] text-[#4c565e] [text-shadow:0_0.75px_0_rgb(255_255_255/0.7)] dark:text-[#a8b2ba] dark:[text-shadow:0_-0.75px_0_rgb(0_0_0/0.75)]">
        NO SLOP
      </span>
    </div>
  );
}

/** Playful factory QC slip that springs out beneath the About header once the sticker is peeled off. */
export function AboutInspectionTag({
  open,
  onRestick,
}: {
  open: boolean;
  onRestick: () => void;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion() === true;

  const specs = [
    { metric: "0%", label: settingsMessages.aboutInspectionNoGradients, accent: false },
    { metric: "0%", label: settingsMessages.aboutInspectionNoSparkles, accent: false },
    { metric: "0%", label: settingsMessages.aboutInspectionNoBuzzwords, accent: false },
    { metric: "100%", label: settingsMessages.aboutInspectionWorkbench, accent: true },
  ] as const;

  return (
    <div className="w-full max-w-sm">
      <FoldPresence>
        {open && (
          <Fold key="inspection-tag">
            <motion.aside
              aria-label={i18n.text(settingsMessages.aboutInspectionTitle)}
              initial={reducedMotion ? false : { opacity: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 360, damping: 28, mass: 0.75 }}
              className="surface-group mt-5 rounded-lg border border-border/80 px-4 py-3 text-left"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wider uppercase text-foreground">
                  <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                  {i18n.text(settingsMessages.aboutInspectionTitle)}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  v{applicationVersion}
                </span>
              </div>

              <div className="my-2.5 border-t border-dashed border-border" aria-hidden="true" />

              <dl className="space-y-1.5 text-xs">
                {specs.map(item => (
                  <div key={item.label.id} className="flex items-baseline gap-3">
                    <dt
                      className={`w-10 shrink-0 font-mono text-[11px] font-medium tabular-nums ${
                        item.accent ? "text-success" : "text-muted-foreground"
                      }`}
                    >
                      {item.metric}
                    </dt>
                    <dd className={item.accent ? "font-medium text-foreground" : "text-muted-foreground"}>
                      {i18n.text(item.label)}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-3 flex items-center justify-between gap-3 border-t border-dashed border-border pt-2.5">
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {i18n.text(settingsMessages.aboutInspectionFootnote)}
                </p>
                <Button size="sm" variant="outline" className="shrink-0" onClick={onRestick}>
                  {i18n.text(settingsMessages.aboutInspectionRestick)}
                </Button>
              </div>
            </motion.aside>
          </Fold>
        )}
      </FoldPresence>
    </div>
  );
}
