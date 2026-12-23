import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Bell, ChevronDown, ChevronLeft, ChevronRight, Pin, PinOff } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useCommandContentHeight } from "@asterism-app/ui/command-motion";
import { IslandOrbit } from "@asterism-app/ui/dynamic-island";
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
import { fadeTransition, islandTransition } from "../../shared/weave/motion";
import { islandKey, type IslandItem } from "./membership";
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
    <div className="flex items-center">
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

/** Measure natural content independently of the folding mask. Grow the window before unfolding
 * and shrink it after folding, without asking the OS to reposition the window on every frame. */
function useIslandFrame(visible: boolean, expanded: boolean) {
  const reduced = useReducedMotion();
  const { ref, height } = useCommandContentHeight(expanded ? "expanded" : "compact");
  const nativeHeight = useRef(0);
  const target = visible ? height : 0;
  const fit = useCallback(() => {
    if (target === undefined || target === nativeHeight.current) return;
    nativeHeight.current = target;
    host.dynamicIsland?.resize(target);
  }, [target]);
  useLayoutEffect(() => {
    if (!target || reduced || target > nativeHeight.current) fit();
  }, [target, reduced, fit]);
  return { ref, height: height ?? "auto", fit, reduced };
}

export function DynamicIsland({ controller }: { controller: ApplicationController }) {
  const { item, index, count, unread, expanded, move, toggle, pin, openMain } = useIslandSelection(controller);
  const { exiting } = useDesktopWindow();
  const i18n = useI18n();
  const [direction, setDirection] = useState(1);
  const trigger = useRef<HTMLButtonElement>(null);
  const frame = useIslandFrame(!!item, expanded);
  if (!item) return null;

  const key = islandKey(item.resource);
  const title = i18n.text(item.title);
  const identity = [title, item.sessionTitle].filter(Boolean).join(" · ");
  const action = i18n.text(expanded ? commonMessages.collapse : commonMessages.expand);
  const previous = i18n.text(messages.previous);
  const next = i18n.text(messages.next);
  const unreadLabel = unread > 0 ? i18n.formatMessage(messages.unread, { count: unread }) : "";
  const status = statuses[!item.available ? "unavailable" : item.notice ?? (item.working ? "running" : "idle")];
  const fallback = <div className="flex min-w-0 items-center gap-2 text-sm">
    <IslandOrbit state={status.state} />
    <span className="truncate">{i18n.text(status.label)}</span>
  </div>;
  function step(delta: number) {
    setDirection(delta);
    move(delta);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      trigger.current?.focus();
      toggle();
    } else if (count > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    }
  }
  return <motion.main className="desktop-island" aria-label={i18n.text(settings.title)} inert={exiting}
    initial={false} animate={{ height: frame.height }} transition={frame.reduced ? { duration: 0 } : islandTransition}
    onAnimationComplete={frame.fit}>
    <div ref={frame.ref} className="desktop-island-layout" data-expanded={expanded}>
      <header className="contents select-none" onKeyDown={onKeyDown}>
        <button ref={trigger} type="button" className="desktop-island-toggle" onClick={toggle}
          aria-expanded={expanded} aria-label={`${action} · ${identity}`} title={identity}
          aria-description={expanded ? undefined : i18n.text(status.label)}>
          <span className="flex min-w-0 flex-col text-left" aria-live="polite">
            <span className="truncate text-sm leading-tight font-semibold">{title}</span>
            {expanded && <span className="truncate text-xs text-muted-foreground">{item.sessionTitle}</span>}
          </span>
          <motion.span className="col-start-3 justify-self-center text-muted-foreground" initial={false}
            animate={{ rotate: expanded ? 180 : 0 }} transition={frame.reduced ? { duration: 0 } : fadeTransition}>
            <ChevronDown className="size-3.5" />
          </motion.span>
        </button>
        {expanded && <ExpandedActions key={key} item={item} pin={pin} openMain={openMain} />}
        <span role="status" className="sr-only">{unreadLabel}</span>
        {count > 1 && <nav className="flex items-center">
          {unread > 0 && <span aria-hidden="true" title={unreadLabel}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-warning tabular-nums">
            <Bell className="size-3.5" />{i18n.formatNumber(unread)}
          </span>}
          <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={previous} title={previous}
            aria-keyshortcuts="ArrowLeft" onClick={() => step(-1)}><ChevronLeft /></Button>
          <span className="text-xs text-muted-foreground tabular-nums">{i18n.formatNumber(index + 1)}/{i18n.formatNumber(count)}</span>
          <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={next} title={next}
            aria-keyshortcuts="ArrowRight" onClick={() => step(1)}><ChevronRight /></Button>
        </nav>}
      </header>
      <motion.div key={key} className="desktop-island-view" inert={!expanded}
        initial={frame.reduced ? false : { x: direction * 24, opacity: 0, filter: "blur(4px)" }}
        animate={{ x: 0, opacity: 1, filter: "blur(0px)" }} transition={fadeTransition}>
        {!item.available || (!expanded && item.sleeping) ? fallback : <SelectedResource
          resource={item.resource} expanded={expanded} working={item.working} notice={item.notice}
          openMain={openMain} fallback={fallback} />}
      </motion.div>
    </div>
  </motion.main>;
}
