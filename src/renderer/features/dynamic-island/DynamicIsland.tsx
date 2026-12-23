import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Bell, ChevronDown, ChevronLeft, ChevronRight, Pin, PinOff } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { useCommandContentHeight } from "@asterism-app/ui/command-motion";
import { NumberFlow } from "@asterism-app/ui/ui/number-flow";
import { IslandLine, IslandOrbit } from "@asterism-app/ui/dynamic-island";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { useSettingsAction } from "@asterism-app/ui/use-settings-action";
import type { ApplicationController } from "../../app/controller";
import { useDesktopWindow } from "../../app/window-state";
import { host } from "../../host";
import { dynamicIslandMessages as messages } from "../../messages/dynamic-island";
import { dynamicIslandSettingsMessages as settings } from "../../messages/dynamic-island-settings";
import { resourceStatusMessages } from "../../messages/resource-status";
import { useI18n } from "../../shared/i18n";
import { easeOut, fastDuration, exitTransition, fadeTransition, islandTransition } from "../../shared/weave/motion";
import { useIslandDrag } from "./drag";
import { islandKey, type IslandItem } from "./membership";
import { trackIslandPointer } from "./pointer";
import { SelectedResource } from "./SelectedResource";
import { useIslandSelection } from "./selection";
import "./dynamic-island.css";

const statuses = {
  unavailable: { state: "error", label: messages.unavailable },
  idle: { state: "idle", label: messages.idle },
  running: { state: "working", label: resourceStatusMessages.running },
  attention: { state: "waiting", label: resourceStatusMessages.attention },
  error: { state: "error", label: resourceStatusMessages.error },
  success: { state: "success", label: resourceStatusMessages.success },
} as const;

function ExpandedActions({ item, pin, openMain }: { item: IslandItem; pin(): Promise<void>; openMain(): void }) {
  const i18n = useI18n();
  const { busy, error, run } = useSettingsAction(settings.pinFailed);
  return <>
    <div className="desktop-island-actions flex items-center">
      <StatefulIconButton className="rounded-full" busy={busy} disabled={!item.available && !item.pinned}
        label={i18n.text(item.pinned ? settings.unpin : settings.pin)} onClick={() => void run(pin)}>
        {item.pinned ? <PinOff /> : <Pin />}
      </StatefulIconButton>
      <IconButton className="rounded-full" label={i18n.text(messages.open)} disabled={!item.available} onClick={openMain}>
        <ArrowUpRight />
      </IconButton>
    </div>
    {error && <p className="col-span-full row-start-3 px-2 text-xs wrap-anywhere text-destructive" role="alert">{i18n.text(error)}</p>}
  </>;
}

/** The content lays out once at its target width. Animate the surrounding aperture,
 * not the text, the document layout, or the transparent BrowserWindow. */
function aperture(width: number, height: number, radius: number) {
  const side = `max(0px, 50% - ${width / 2}px)`;
  return `inset(0px ${side} max(0px, 100% - ${height}px) ${side} round ${radius}px)`;
}

const closed = { clipPath: aperture(56, 10, 32), opacity: 0 };

type IslandSelection = ReturnType<typeof useIslandSelection>;

function IslandSurface({ item, index, count, unread, expanded, move, toggle, pin, openMain, direction, occurrence,
  ambiguous, stowed, setStowed }: IslandSelection & { item: IslandItem }) {
  const { exiting } = useDesktopWindow();
  const i18n = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const shell = useRef<HTMLElement>(null);
  const width = stowed ? 80 : expanded ? 460 : count > 1 ? 396 : 312;
  const gutter = expanded || stowed ? 0 : 8;
  const span = width + 2 * gutter;
  const drag = useIslandDrag(span, () => setStowed(true), () => stowed ? setStowed(false) : toggle());
  const present = useIsPresent();
  const reduced = useReducedMotion();
  // Hover moves the edges and contents, never the grid tracks or the line's reading viewport.
  const spread = hover && !reduced ? gutter : 0;
  const { ref, height } = useCommandContentHeight(stowed ? "stowed" : expanded ? "expanded" : "compact");
  useLayoutEffect(() => {
    const desktop = host.dynamicIsland;
    if (!desktop) return;
    const stop = desktop.onOffset(offset => shell.current?.style.setProperty("--anchor", `${offset}px`));
    const untrack = trackIslandPointer(desktop);
    return () => { stop(); untrack(); };
  }, []);
  const key = islandKey(item.resource);
  const title = i18n.text(item.title);
  const identity = [title, item.sessionTitle].filter(Boolean).join(" · ");
  const action = i18n.text(stowed ? messages.restore : expanded ? commonMessages.collapse : commonMessages.expand);
  const previous = i18n.text(messages.previous);
  const next = i18n.text(messages.next);
  const unreadLabel = unread > 0 ? i18n.formatMessage(messages.unread, { count: unread }) : "";
  const status = statuses[!item.available ? "unavailable" : item.notice ?? (item.working ? "running" : "idle")];
  const hint = stowed ? [action, title, i18n.text(status.label)].join(" · ")
    : expanded ? identity : `${identity}\n${i18n.text(messages.drag)}`;
  const fallback = <div className="flex min-w-0 items-center gap-2 text-sm text-white/75">
    <IslandOrbit state={status.state} />
    <IslandLine identity={status.state} text={i18n.text(status.label)} />
  </div>;
  function onKeyDown(event: KeyboardEvent) {
    if (stowed || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
      event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key === "Escape" && expanded && event.currentTarget.contains(event.target as Node)) {
      event.preventDefault();
      trigger.current?.focus();
      toggle();
    } else if (count > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")
      && trigger.current?.parentElement?.contains(event.target as Node)) {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    }
  }
  const slide = reduced ? false : { x: direction * 24, opacity: 0 };
  const rest = { x: 0, opacity: 1 };
  const lastOccurrence = useRef(occurrence);
  useLayoutEffect(() => {
    const fresh = lastOccurrence.current !== occurrence;
    lastOccurrence.current = occurrence;
    if (reduced || !fresh || expanded) return;
    const pulse = shell.current?.animate(
      [{ scale: "1" }, { scale: "0.975" }, { scale: "1" }],
      { duration: 1000 * fastDuration * 2, easing: `cubic-bezier(${easeOut})` },
    );
    return () => pulse?.cancel();
  }, [occurrence, reduced, expanded]);
  return <motion.main ref={shell} className="desktop-island" aria-label={i18n.text(settings.title)} inert={exiting || !present}
    onKeyDown={onKeyDown} onHoverStart={() => setHover(true)} onHoverEnd={() => setHover(false)}
    initial={reduced ? false : { ...closed, "--half-span": `${span / 2}px` }}
    animate={{ "--half-span": `${span / 2}px`, opacity: 1,
      clipPath: aperture(width + 2 * spread, height ?? 0, stowed ? 6 : expanded ? 26 : 32) }}
    exit={reduced ? undefined : { ...closed, transition: exitTransition }}
    transition={reduced ? { duration: 0 } : islandTransition}>
    <div ref={ref} className="desktop-island-layout" style={{ width }} data-expanded={expanded} data-spread={!!spread} data-stowed={stowed}>
      <motion.div aria-hidden="true" className="desktop-island-rim" initial={false}
        animate={{ scaleX: 1 + 2 * spread / width }} transition={islandTransition}>
        {occurrence > 0 && <span key={occurrence} className="desktop-island-pulse" data-kind={item.notice} />}
      </motion.div>
      <header className="contents select-none">
        <button ref={trigger} type="button" className="desktop-island-toggle" {...(expanded ? { onClick: toggle } : drag)}
          aria-expanded={expanded} aria-label={stowed ? hint : `${action} · ${identity}`} title={hint}
          aria-describedby={expanded || stowed ? undefined : "compact-activity"}>
          {stowed ? <span aria-hidden="true" className="island-signal" data-state={status.state} /> : <>
            <motion.span key={key} className="flex min-w-0 flex-col text-left" aria-live="polite"
              initial={slide && { ...slide, filter: "blur(4px)" }} animate={{ ...rest, filter: "blur(0px)" }} transition={fadeTransition}>
              <span className="truncate text-sm leading-tight font-semibold">{title}</span>
              {(expanded || ambiguous) && <span className="truncate text-xs text-muted-foreground">{item.sessionTitle}</span>}
            </motion.span>
            <motion.span className="col-start-3 justify-self-center text-muted-foreground" initial={false}
              animate={{ rotate: expanded ? 180 : 0 }} transition={reduced ? { duration: 0 } : fadeTransition}>
              <ChevronDown className="size-3.5" />
            </motion.span>
          </>}
        </button>
        {expanded && <ExpandedActions key={key} item={item} pin={pin} openMain={openMain} />}
        <span role="status" className="sr-only">{unreadLabel}</span>
        {!stowed && count > 1 && <nav className="desktop-island-nav">
          {unread > 0 && <span aria-hidden="true" title={unreadLabel}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-warning">
            <Bell className="size-3.5" /><NumberFlow value={unread} />
          </span>}
          <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={previous} title={previous}
            aria-keyshortcuts="ArrowLeft" onClick={() => move(-1)}><ChevronLeft /></Button>
          <span className="inline-flex items-center text-xs tabular-nums">
            <NumberFlow value={index + 1} />/<NumberFlow value={count} />
          </span>
          <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={next} title={next}
            aria-keyshortcuts="ArrowRight" onClick={() => move(1)}><ChevronRight /></Button>
        </nav>}
      </header>
      {!stowed && <motion.div key={key} className="desktop-island-view" id={expanded ? undefined : "compact-activity"} inert={!expanded}
        initial={slide} animate={rest} transition={fadeTransition}>
        {!item.available || (!expanded && item.sleeping) ? fallback : <SelectedResource
          resource={item.resource} expanded={expanded} working={item.working} notice={item.notice}
          openMain={openMain} fallback={fallback} />}
      </motion.div>}
    </div>
  </motion.main>;
}

export function DynamicIsland({ controller }: { controller: ApplicationController }) {
  const selection = useIslandSelection(controller);
  return <AnimatePresence>
    {selection.item && <IslandSurface {...selection} item={selection.item} />}
  </AnimatePresence>;
}
