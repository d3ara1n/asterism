import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pluginOf } from "@asterism-app/sdk/contracts";
import { RendererPreferencesProvider, useI18n } from "@asterism-app/sdk/renderer";
import { resolveAgentModelSelection, type AgentSelection } from "@asterism-app/builtin-api/contracts";
import { useSettingsConfiguration } from "../../configuration/renderer-state";
import { agentUI, AgentUIRendererProvider, AgentModelSelectionProvider, type AgentModelSelection, type AgentToolbarItemProps, type AgentComposerPanelProps, type AgentUIContribution, type AgentOverlayPosition, type AgentOverlayProps, type AgentModalProps } from "@asterism-app/builtin-api/renderer";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, cn } from "@asterism-app/sdk/ui";
import { useRendererApplication } from "@asterism-app/sdk/renderer";
import { createComposerVisibility } from "./composer-visibility";
import { ScrollArea } from "./ScrollArea";
import { AgentCommands } from "../command/AgentCommands";
import { ComposerPanel } from "./ComposerPanel";
import styles from "./agent-ui.module.css";

import shared from "../../shared/shared.module.css";
type RegionPosition = AgentOverlayPosition | "toolbar" | "composerPanels";
interface CardUI {
  targets: Record<RegionPosition, HTMLDivElement | null>;
  refs: Record<Exclude<RegionPosition, "center">, (element: HTMLDivElement | null) => void>;
  composer: ReturnType<typeof createComposerVisibility>;
}
const Context = createContext<CardUI | null>(null);
const ContributionContext = createContext<{ id: string; order: number } | null>(null);
const renderer = { ToolbarItem, ComposerPanel: ComposerPanelPortal, Overlay, Modal, ScrollArea };
function useCardUI() {
  const context = useContext(Context);
  if (!context) throw new Error("Agent UI requires its card layout.");
  return context;
}

/** Retains independent targets and input-area constraints for each card; portals preserve contributors' React context. */
export function AgentUI({ selection, children }: { selection: AgentSelection | null; children: ReactNode }) {
  const [top, setTop] = useState<HTMLDivElement | null>(null);
  const [center, setCenter] = useState<HTMLDivElement | null>(null);
  const [bottom, setBottom] = useState<HTMLDivElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [composerPanels, setComposerPanels] = useState<HTMLDivElement | null>(null);
  const [composer] = useState(createComposerVisibility);
  const composerHidden = useSyncExternalStore(composer.subscribe, composer.getSnapshot);
  const { snapshot: configuration } = useSettingsConfiguration();
  const modelSelection = useMemo<AgentModelSelection>(() => ({
    selection,
    ...(selection && configuration ? resolveAgentModelSelection(configuration, selection)
      : { reference: null, model: null, thinking: null }),
  }), [selection, configuration]);
  const value = useMemo<CardUI>(() => ({
    targets: { top, center, bottom, toolbar, composerPanels },
    refs: { top: setTop, bottom: setBottom, toolbar: setToolbar, composerPanels: setComposerPanels },
    composer,
  }), [top, center, bottom, toolbar, composerPanels, composer]);
  return <Context.Provider value={value}><AgentUIRendererProvider value={renderer}><AgentModelSelectionProvider value={modelSelection}>
    <AgentCommands composerHidden={composerHidden}>
      {children}
      <div className={styles.centerOverlayHost}>
        <div ref={setCenter} className={styles.centerOverlayStack} />
      </div>
      <Contributions />
    </AgentCommands>
  </AgentModelSelectionProvider></AgentUIRendererProvider></Context.Provider>;
}

export function AgentToolbar({ className }: { className?: string }) {
  const { refs } = useCardUI();
  return <div ref={refs.toolbar} className={cn(styles.toolbar, className)} />;
}

/** Plugin sections at the top of the composer tray; they leave with the tray when an overlay hides the composer. */
export function AgentComposerPanels() {
  const { refs } = useCardUI();
  return <div ref={refs.composerPanels} className={styles.composerPanels} />;
}

export function AgentUIRegion({ position }: { position: "top" | "bottom" }) {
  const { refs } = useCardUI();
  return <div ref={refs[position]} className={styles.region} />;
}

function Contributions() {
  const entries = useSyncExternalStore(agentUI.subscribe, agentUI.getSnapshot);
  return entries.map((entry, order) => <Contribution key={entry.id} entry={entry} order={order} />);
}
function Contribution({ entry, order }: { entry: AgentUIContribution; order: number }) {
  const services = useRendererApplication();
  const preferences = useMemo(() => services.preferences(pluginOf(entry.id)!), [services, entry.id]);
  const identity = useMemo(() => ({ id: entry.id, order }), [entry.id, order]);
  return <ContributionContext.Provider value={identity}>
    <RendererPreferencesProvider value={preferences}><entry.Component /></RendererPreferencesProvider>
  </ContributionContext.Provider>;
}

export function useComposerHidden(): boolean {
  const { composer } = useCardUI();
  return useSyncExternalStore(composer.subscribe, composer.getSnapshot);
}
function useHideComposer(hidden: boolean) {
  const { composer } = useCardUI();
  useLayoutEffect(() => hidden ? composer.hide() : undefined, [composer, hidden]);
}
function Overlay({ position, hideComposer = false, children }: AgentOverlayProps) {
  useHideComposer(hideComposer);
  // The shell does not clip; AgentScrollArea consistently provides local scrolling viewports and focus-ring clearance.
  return <ContributionPortal position={position}>
    <div className={cn("surface-floating nokey", styles.overlaySurface)}>{children}</div>
  </ContributionPortal>;
}
function ToolbarItem({ children }: AgentToolbarItemProps) {
  return <ContributionPortal position="toolbar" className={cn("nodrag nopan nokey", styles.toolbarItem)}>
    {children}
  </ContributionPortal>;
}
function ComposerPanelPortal(props: AgentComposerPanelProps) {
  const contribution = useContext(ContributionContext);
  if (!contribution) throw new Error("AgentComposerPanel requires a registered Agent UI contribution.");
  return <ContributionPortal position="composerPanels" className={cn("nodrag nopan nokey", shared.minW0)}>
    <ComposerPanel key={props.id} contributionId={contribution.id} {...props} />
  </ContributionPortal>;
}
function ContributionPortal({ position, className = "", children }: {
  position: RegionPosition; className?: string; children: ReactNode;
}) {
  const { targets } = useCardUI();
  const order = useContext(ContributionContext)?.order ?? 0;
  const [container] = useState(() => document.createElement("div"));
  const target = targets[position];
  // Portal targets stay stable; position changes move only containers, preserving form state and subscriptions.
  useLayoutEffect(() => {
    if (!target) { container.remove(); return; }
    const focus = document.activeElement;
    container.style.order = String(order);
    // DOM order matches visual order; contributions shown later still participate in keyboard navigation in registration order.
    const next = Array.from(target.children).find(child => child instanceof HTMLElement && Number(child.style.order) > order);
    target.insertBefore(container, next ?? null);
    if (focus instanceof HTMLElement && container.contains(focus)) focus.focus({ preventScroll: true });
  }, [container, target, order]);
  useLayoutEffect(() => { container.className = className; }, [container, className]);
  useLayoutEffect(() => () => { container.remove(); }, [container]);
  return target ? createPortal(children, container) : null;
}
function Modal({ open, onOpenChange, title, description, size = "default", hideComposer = false, children }: AgentModalProps) {
  const i18n = useI18n();
  const descriptionId = useId();
  const previousFocus = useRef<HTMLElement | null>(null);
  useHideComposer(open && hideComposer);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={cn("nodrag nopan nokey", size === "wide" && styles.wideModal)}
      showCloseButton={!!onOpenChange} aria-describedby={description ? descriptionId : undefined}
      onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
      }}>
      <DialogHeader><DialogTitle>{i18n.text(title)}</DialogTitle>
        {description && <DialogDescription id={descriptionId}>{i18n.text(description)}</DialogDescription>}
      </DialogHeader>
      {children}
    </DialogContent>
  </Dialog>;
}
