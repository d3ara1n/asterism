import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { IconButton, commandMotion, commandSurfaceMotion, commonMessages as uiMessages, cn } from "@asterism-app/sdk/ui";
import { commandMessages } from "../../messages/command";
import { CommandPalette, firstEntry, type CommandHost, type CommandPage, type CommandPanelDefinition } from "./CommandPalette";
import { useSavedTextCommands } from "./saved-text";
import { useConversationCommands } from "./conversation";
import shared from "../../shared/shared.module.css";
import styles from "./command.module.css";

/** Each Agent view owns its keyboard scope and a command surface that is modal only within that view. */
export function AgentCommands({ children, composerHidden }: { children: ReactNode; composerHidden: boolean }) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  // List pages form a stack; a panel replaces the list and has no parent level.
  const [stack, setStack] = useState<readonly string[]>(["root"]);
  const [panel, setPanel] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [value, setValue] = useState("");
  const previousFocus = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(true);
  const scrim = useRef<HTMLDivElement>(null);

  const host: CommandHost = {
    openPage: id => navigate([...stack, id]),
    openPanel: id => setPanel(id),
    // Completed actions close independently of the dismissal guard captured while pending.
    close: () => setOpen(false),
  };
  const contributions = [useConversationCommands(host), useSavedTextCommands(host, composerHidden, open)];
  const busy = contributions.some(contribution => contribution.busy);
  const pages: Record<string, CommandPage> = Object.assign({
    root: { id: "root", placeholder: i18n.text(commandMessages.placeholder), groups: contributions.flatMap(contribution => contribution.groups) },
  }, ...contributions.map(contribution => contribution.pages));
  const panels: Record<string, CommandPanelDefinition> = Object.assign({}, ...contributions.map(contribution => contribution.panels));
  const activePanel = panel ? panels[panel] ?? null : null;
  const page = pages[stack.at(-1)!];

  function navigate(next: readonly string[]) {
    setStack(next); setSearch(""); setValue(firstEntry(pages[next.at(-1)!]));
  }
  function show() {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    restoreFocus.current = true;
    setPanel(null);
    navigate(["root"]);
    setOpen(true);
  }
  function close() { if (!busy) setOpen(false); }
  const back = () => { if (stack.length > 1) navigate(stack.slice(0, -1)); };

  return <div tabIndex={-1} className={styles.scope}
    onPointerDown={event => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      // Blank content can own the shortcut without taking focus from controls or editors.
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest("button, a, input, textarea, select, [contenteditable], [tabindex]");
      if (!control || control === event.currentTarget) event.currentTarget.focus({ preventScroll: true });
    }}
    onKeyDownCapture={event => {
      if (!event.currentTarget.contains(event.target as Node) || event.defaultPrevented || event.nativeEvent.isComposing
        || event.repeat || event.shiftKey || event.altKey
        || !event.ctrlKey || event.metaKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault(); event.stopPropagation();
      if (open) close(); else show();
    }}>
    {children}
    <Dialog.Root open={open} modal={false} onOpenChange={next => { if (!next) close(); }}>
      <AnimatePresence>
        {open && <motion.div key="scrim" ref={scrim} aria-hidden
          className={cn("nodrag nopan", styles.scrim)}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reducedMotion ? 0 : commandMotion.exit, ease: commandMotion.exitEase } }}
          transition={{ duration: reducedMotion ? 0 : commandMotion.enter, ease: commandMotion.ease }} />}
        {open && <Dialog.Content key="panel" forceMount asChild aria-describedby={undefined}
          onKeyDown={event => event.stopPropagation()}
          onEscapeKeyDown={event => { event.preventDefault(); close(); }}
          onInteractOutside={event => {
            if (busy) { event.preventDefault(); return; }
            // Dismissing through the scrim returns to the previous control; other outside targets keep their own focus.
            restoreFocus.current = event.target === scrim.current;
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (restoreFocus.current && previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
          }}>
          {/* The dialog node stays fixed: FocusScope restarts when it changes, restoring the opener's focus and dismissing as focus-outside.
              It spans the Agent view without taking pointer input, so outside presses still reach the scrim; the surface inside carries the exit motion. */}
          <div className={cn("nodrag nopan nokey", styles.dialogFrame)}>
            {/* Lists float near the top; a panel fills the Agent view with shell-and-sheet layering. Switching remounts with an entry motion. */}
            <motion.div key={activePanel ? panel! : "list"}
              className={cn(styles.surface, activePanel ? styles.surfacePanel : cn("surface-floating", styles.surfacePalette))}
              {...commandSurfaceMotion(!!reducedMotion)}>
              {activePanel ? <>
                <div className={styles.panelHeader}>
                  {activePanel.icon && <span aria-hidden="true" className={styles.panelIcon}>{activePanel.icon}</span>}
                  <Dialog.Title className={cn("type-label", shared.truncateGrow)}>{activePanel.title}</Dialog.Title>
                  <IconButton size="icon-sm" label={i18n.text(uiMessages.close)} onClick={close}><X /></IconButton>
                </div>
                <div className={styles.panelSheet}>{activePanel.render()}</div>
              </> : <>
                <Dialog.Title className={shared.srOnly}>{i18n.text(commandMessages.title)}</Dialog.Title>
                <CommandPalette page={page} depth={stack.length - 1} disabled={busy} search={search} onSearch={setSearch}
                  value={value} onValue={setValue} onBack={back} />
              </>}
            </motion.div>
          </div>
        </Dialog.Content>}
      </AnimatePresence>
    </Dialog.Root>
  </div>;
}
