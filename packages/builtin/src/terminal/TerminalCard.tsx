import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { CardHeader, useCardPresentationActive, useI18n, useRendererCalls, useRendererObject } from "@asterism-app/sdk/renderer";
import { Button, IconButton, ConfirmDialog, type StatusTone, cn } from "@asterism-app/sdk/ui";
import { toast } from "sonner";
import { Play, Power, RotateCcw } from "lucide-react";
import { terminalMessages } from "../messages/terminal";
import { CloseTerminal, StartTerminal, TerminalScreenChannel } from "./contract";
import type { ChannelEnd, TerminalConfig, TerminalState, TerminalUp } from "@asterism-app/sdk/contracts";
import { useTerminalStatus } from "./link";
import { ScreenWriter } from "./screen-writer";
import { terminalTypography } from "./typography";
import shared from "../shared/shared.module.css";
import styles from "./terminal.module.css";

/** The browser copy retains input capability; the backend's sole parser answers terminal-protocol queries. */
function passiveProtocol(terminal: Terminal) {
  for (const final of ["c", "n", "t"]) for (const prefix of ["", "?", ">", "="])
    terminal.parser.registerCsiHandler({ final, ...(prefix ? { prefix } : {}) }, () => true);
  for (const prefix of ["", "?"]) terminal.parser.registerCsiHandler({ final: "p", intermediates: "$", ...(prefix ? { prefix } : {}) }, () => true);
  terminal.parser.registerDcsHandler({ final: "q", intermediates: "$" }, () => true);
  for (const code of [4, 10, 11, 12]) terminal.parser.registerOscHandler(code, data => data.includes("?"));
}
const tones: Record<TerminalState, StatusTone> = { inactive: "neutral", starting: "progress", idle: "success", running: "progress", unknown: "neutral", exited: "neutral", failed: "error" };


/** Card header: instance status, working directory, and close action. Closing ends the shell while retaining the resource object for reopening. */
export function TerminalHeader({ data }: { data: TerminalConfig }) {
  const object = useRendererObject(), calls = useRendererCalls(), i18n = useI18n();
  const { status } = useTerminalStatus(object);
  const [confirming, setConfirming] = useState(false), [closing, setClosing] = useState(false);
  const close = async () => {
    setClosing(true);
    try {
      await calls.invoke(CloseTerminal, {}, { object: object.ref });
      return true;
    } catch (failure) {
      return i18n.formatMessage(terminalMessages.failed, { error: failure instanceof Error ? failure.message : String(failure) });
    } finally { setClosing(false); }
  };
  const warn = status.state === "running" || status.state === "unknown" || status.state === "starting";
  return <CardHeader status={{ tone: tones[status.state], label: i18n.formatMessage(terminalMessages.state, { state: status.state }) }}
    summary={<bdi className={shared.mono}>{status.cwd ?? data.cwd}</bdi>} actions={<>
    {status.state !== "inactive" && <IconButton label={i18n.formatMessage(terminalMessages.close)} disabled={closing}
      onClick={async () => {
        if (warn) { setConfirming(true); return; }
        const result = await close();
        if (result !== true) toast.error(result);
      }}><Power /></IconButton>}
    <ConfirmDialog destructive open={confirming} title={terminalMessages.closeTitle}
      description={status.state === "running" ? terminalMessages.runningWarning : terminalMessages.unknownWarning}
      action={terminalMessages.close} onConfirm={close} onClose={() => setConfirming(false)} />
  </>} />;
}

/** Card body: terminal screen and open/reopen entry point; configuration and status appear in the header. */
export function TerminalCard() {
  const object = useRendererObject(), calls = useRendererCalls(), i18n = useI18n();
  const { status, end: statusEnd } = useTerminalStatus(object);
  const { openChannel } = object;
  const [screenEnd, setScreenEnd] = useState<ChannelEnd | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const pendingFocus = useRef(false);
  const [error, setError] = useState<string | null>(null), [starting, setStarting] = useState(false);
  // Open a screen only on first presentation, then preserve its parser and scroll position across pans.
  const presenting = useCardPresentationActive();
  const [attached, setAttached] = useState(status.state !== "inactive" && presenting);
  const needsScreen = status.state !== "inactive" && (presenting || attached);
  if (attached !== needsScreen) setAttached(needsScreen);
  const end = statusEnd ?? (needsScreen ? screenEnd : null);
  useEffect(() => {
    const host = container.current;
    if (!host || !needsScreen) return;
    const terminal = new Terminal({ cols: 100, rows: 28, scrollback: 5000, allowProposedApi: true,
      ...terminalTypography(), cursorBlink: false,
      theme: { background: "#1e1e1e", foreground: "#d4d4d4", cursor: "#d4d4d4" } });
    const fit = new FitAddon();
    terminal.loadAddon(fit); passiveProtocol(terminal);
    terminal.open(host);
    // Browsers limit WebGL contexts; fall back to DOM rendering if context creation fails or the context is lost.
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      terminal.loadAddon(webgl);
    } catch (failure) { console.warn("Terminal WebGL rendering is unavailable; using DOM rendering.", failure); }
    terminalRef.current = terminal;
    let focused = host.contains(document.activeElement);
    const syncBlink = () => {
      const blink = focused && document.visibilityState === "visible" && document.hasFocus();
      if (terminal.options.cursorBlink !== blink) terminal.options.cursorBlink = blink;
    };
    const onFocusIn = () => { focused = true; syncBlink(); };
    const onFocusOut = (event: FocusEvent) => {
      focused = event.relatedTarget instanceof Node && host.contains(event.relatedTarget);
      syncBlink();
    };
    host.addEventListener("focusin", onFocusIn);
    host.addEventListener("focusout", onFocusOut);
    document.addEventListener("visibilitychange", syncBlink);
    window.addEventListener("focus", syncBlink);
    window.addEventListener("blur", syncBlink);
    if (pendingFocus.current) {
      pendingFocus.current = false;
      terminal.focus();
      focused = host.contains(document.activeElement);
    }
    syncBlink();
    const channel = openChannel(TerminalScreenChannel);
    const send = (message: TerminalUp) => {
      try { channel.send(message); } catch { /* The channel end reports the failure. */ }
    };
    const screen = new ScreenWriter(terminal, chars => send({ type: "ack", chars }));
    channel.onMessage(frame => screen.receive(frame));
    setScreenEnd(null);
    void channel.closed.then(reason => {
      if (terminalRef.current === terminal) setScreenEnd(reason);
    });
    const input = terminal.onData(text => send({ type: "input", data: text }));
    const binary = terminal.onBinary(text => send({ type: "binary", data: text }));
    terminal.attachCustomKeyEventHandler(event => {
      if (event.type === "keydown" && (event.metaKey || (event.ctrlKey && event.shiftKey)) && event.key.toLowerCase() === "c" && terminal.hasSelection()) {
        void navigator.clipboard.writeText(terminal.getSelection()).catch(failure => setError(String(failure))); return false;
      }
      return true;
    });
    let scheduled = 0;
    // Dimensions reported by the backend are authoritative; local dimensions are only suggestions.
    const fitScreen = () => {
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() => {
        if (!host.clientWidth || !host.clientHeight) return;
        const size = fit.proposeDimensions();
        if (size && (size.cols !== terminal.cols || size.rows !== terminal.rows)) send({ type: "resize", cols: size.cols, rows: size.rows });
      });
    };
    const observer = new ResizeObserver(fitScreen);
    const typographyObserver = new MutationObserver(() => {
      const { fontFamily, fontSize } = terminalTypography();
      if (terminal.options.fontFamily === fontFamily && terminal.options.fontSize === fontSize) return;
      terminal.options.fontFamily = fontFamily;
      terminal.options.fontSize = fontSize;
      fitScreen();
    });
    typographyObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    observer.observe(host);
    return () => {
      host.removeEventListener("focusin", onFocusIn);
      host.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("visibilitychange", syncBlink);
      window.removeEventListener("focus", syncBlink);
      window.removeEventListener("blur", syncBlink);
      observer.disconnect(); typographyObserver.disconnect(); cancelAnimationFrame(scheduled);
      input.dispose(); binary.dispose(); screen.dispose(); channel.close();
      terminal.dispose(); terminalRef.current = null;
    };
  }, [openChannel, needsScreen]);
  const start = async () => {
    setStarting(true); setError(null);
    pendingFocus.current = true;
    try {
      await calls.invoke(StartTerminal, {}, { object: object.ref });
      if (terminalRef.current) {
        pendingFocus.current = false;
        terminalRef.current.focus();
      }
    }
    catch (failure) {
      pendingFocus.current = false;
      setError(failure instanceof Error ? failure.message : String(failure));
    }
    finally { setStarting(false); }
  };
  const stopped = status.state === "exited" || status.state === "failed";
  const message = end ? end.message ?? end.reason : error ?? status.error;
  // The terminal screen stays dark (ANSI colors are designed for a dark background); the bottom hint bar joins the same dark screen rather than separating from the card content surface.
  return <div className={styles.screen}>
    <div className={cn("nodrag nopan", styles.viewport)} onKeyDown={event => event.stopPropagation()}>
      {/* Internal xterm layers have z-index values; isolate them in a stacking context so overlays appear above them in document order. */}
      <div ref={container} className={styles.xtermHost} />
      {status.state === "inactive" && <div className={styles.inactiveOverlay}>
        <p className={styles.inactiveMessage}>{i18n.formatMessage(terminalMessages.inactive)}</p>
        <Button variant="secondary" size="sm" disabled={starting || !object.view.ready || !!end} onClick={() => { void start(); }}><Play />{i18n.formatMessage(terminalMessages.start)}</Button>
      </div>}
    </div>
    {stopped && <div className={styles.stoppedBar}>
      <p className={cn("type-caption", styles.stoppedText)}>{status.state === "exited"
        ? i18n.formatMessage(terminalMessages.exited, { code: status.exitCode ?? "?" })
        : i18n.formatMessage(terminalMessages.failed, { error: status.error ?? "" })}</p>
      <Button size="xs" variant="secondary" disabled={starting || !object.view.ready || !!end} onClick={() => { void start(); }}><RotateCcw />{i18n.formatMessage(terminalMessages.restart)}</Button>
    </div>}
    {status.state === "unknown" && !status.integration && <p className={cn("type-caption", styles.noticeBar)}>{i18n.formatMessage(terminalMessages.noIntegration)}</p>}
    {message && (!stopped || end) && <p className={cn("type-caption", styles.errorBar)}>{i18n.formatMessage(terminalMessages.failed, { error: message })}</p>}
  </div>;
}
