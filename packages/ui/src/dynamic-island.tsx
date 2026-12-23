import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, ArrowUpRight, CircleQuestionMark, Clock3, ListPlus, LoaderCircle } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import type { IslandComposerProps, IslandLineProps, IslandMessageProps, IslandOrbitProps } from "@asterism-app/sdk/ui";
import { commandMotion } from "./command-motion";
import { IconButton } from "./ui/icon-button";
import { Textarea } from "./ui/textarea";
import "./dynamic-island.css";

export function IslandOrbit({ state, icon, identity }: IslandOrbitProps) {
  const reduced = useReducedMotion();
  return <span aria-hidden="true" className="island-signal" data-state={state}>
    <span className="island-halo" />
    <AnimatePresence initial={false}>
      <motion.span key={state} className="island-symbol"
        initial={reduced ? false : { opacity: 0, scale: 0.45, rotate: -35 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        exit={reduced ? undefined : { opacity: 0, scale: 0.6, rotate: 30 }} transition={exchange}>
        {state === "waiting" ? <CircleQuestionMark className="size-[18px]" />
          : state === "writing" ? <span className="island-wave">{[0, 1, 2, 3, 4].map(i =>
            <i key={i} style={{ animationDelay: `-${i * 0.16}s` }} />)}</span>
          : <svg viewBox="0 0 24 24" className="size-full fill-current" strokeLinecap="round" strokeLinejoin="round">
            {state === "thinking" && <g className="island-cluster">
              {[0, 120, 240].map(angle => <g key={angle} transform={`rotate(${angle} 12 12)`}>
                <circle className="island-particle" cx="12" cy="5" r="2.6" style={{ animationDelay: `-${angle / 240}s` }} />
              </g>)}
              <circle cx="12" cy="12" r="1.6" />
            </g>}
            {state === "working" && <g className="island-track" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" opacity=".2" />
              <path key={identity} className={icon ? "island-track-kick" : undefined}
                d="M2 12a10 10 0 0 1 10-10M22 12a10 10 0 0 1-10 10" />
            </g>}
            {state === "success" && <path className="island-check" pathLength="1" d="m4 12 5 5L20 6" fill="none" stroke="currentColor" strokeWidth="3" />}
            {state === "error" && <path className="island-error" d="M12 4v10M12 19v.2" stroke="currentColor" strokeWidth="3.5" />}
            {state === "idle" && <circle className="island-idle" cx="12" cy="12" r="4" />}
          </svg>}
        {state === "working" && icon && <span key={identity} className="island-tool">{icon}</span>}
      </motion.span>
    </AnimatePresence>
  </span>;
}

const exchange = { duration: commandMotion.enter, ease: commandMotion.ease };
// Complementary masks travel together so the incoming summary replaces the
// original from right to left without moving the baseline or blanking the line.
const wipe = { duration: commandMotion.enter * 3, ease: "easeInOut" } as const;
const centered = { y: 0, rotateX: 0, opacity: 1, filter: "blur(0px)", clipPath: "inset(0% 0% 0% 0%)" };
const lineMotion = {
  enter: (reveal: boolean) => reveal ? { ...centered, clipPath: "inset(0% 0% 0% 100%)" }
    : { ...centered, y: "80%", rotateX: -65, opacity: 0, filter: "blur(3px)" },
  center: (reveal: boolean) => ({ ...centered, transition: reveal ? wipe : exchange }),
  exit: (reveal: boolean) => reveal ? { clipPath: "inset(0% 100% 0% 0%)", transition: wipe }
    : { y: "-80%", rotateX: 65, opacity: 0, filter: "blur(3px)" },
};

function StreamTail({ text }: { text: string }) {
  const [run, setRun] = useState({ text, start: text.length });
  if (text !== run.text) setRun({ text, start: text.startsWith(run.text) ? run.text.length : text.length });
  const viewport = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const frame = viewport.current!;
    const line = content.current!;
    // Start at the tail even when attaching late. Only subsequent changes glide into place.
    function align() {
      const overflow = Math.max(0, line.offsetWidth - frame.clientWidth);
      line.style.transform = `translateX(${-overflow}px)`;
      frame.style.maskImage = overflow ? "linear-gradient(to right, transparent, black 1em)" : "";
    }
    align();
    const observer = new ResizeObserver(() => {
      line.classList.add("motion-safe:transition-transform", "motion-safe:duration-(--motion-fast)");
      align();
    });
    observer.observe(frame);
    observer.observe(line);
    return () => observer.disconnect();
  }, []);
  return <span ref={viewport} className="block overflow-clip">
    <span ref={content} className="block w-max ease-(--ease-out)">
      {text.slice(0, run.start)}<span key={run.start} className="island-ink">{text.slice(run.start)}</span>
    </span>
  </span>;
}

/** Travel only the overflow, at a steady reading speed, with time to read both ends. */
function SummaryLine({ text }: { text: string }) {
  const viewport = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    if (reduced) return;
    const frame = viewport.current!;
    const line = content.current!;
    let animation: Animation | undefined;
    const observer = new ResizeObserver(() => {
      animation?.cancel();
      const distance = line.offsetWidth - frame.clientWidth;
      if (distance <= 0) return;
      const travel = distance / 32;
      const pause = 1.2;
      const duration = travel + pause;
      const end = `translateX(${-distance}px)`;
      animation = line.animate([
        { transform: "translateX(0)" },
        { transform: "translateX(0)", offset: pause / 2 / duration },
        { transform: end, offset: 1 - pause / 2 / duration },
        { transform: end },
      ], { duration: duration * 1000, delay: (wipe.duration + pause / 2) * 1000, iterations: Infinity, direction: "alternate" });
    });
    observer.observe(frame);
    observer.observe(line);
    return () => { observer.disconnect(); animation?.cancel(); };
  }, [text, reduced]);
  return <span ref={viewport} className="block overflow-clip">
    <span ref={content} className={reduced ? "block truncate" : "block w-max"}>{text}</span>
  </span>;
}

export function IslandLine({ identity, text, mode = "flip" }: IslandLineProps) {
  const reduced = useReducedMotion();
  const reveal = mode === "reveal";
  return <span className="grid min-w-0 flex-1 overflow-clip whitespace-nowrap [perspective:180px]">
    <AnimatePresence initial={false} custom={reveal}>
      <motion.span key={identity} className="col-start-1 row-start-1 min-w-0 truncate" variants={lineMotion}
        custom={reveal} initial={reduced ? false : "enter"} animate="center" exit={reduced ? undefined : "exit"} transition={exchange}>
        {mode === "stream" ? <StreamTail text={text} /> : reveal ? <SummaryLine text={text} /> : text}
      </motion.span>
    </AnimatePresence>
  </span>;
}

function MessageContent({ children }: { children: ReactNode }) {
  return <div inert={!useIsPresent()}>{children}</div>;
}

export function IslandMessage({ identity, children }: IslandMessageProps) {
  const reduced = useReducedMotion();
  return <div className="relative min-w-0 overflow-clip">
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={identity} initial={reduced ? false : { y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        exit={reduced ? undefined : { y: -24, opacity: 0 }} transition={exchange}>
        <MessageContent>{children}</MessageContent>
      </motion.div>
    </AnimatePresence>
  </div>;
}

export function IslandComposer({ value, onChange, onSend, placeholder, sendLabel, disabled,
  mode = "send", sending, queued, invalid }: IslandComposerProps) {
  const canSend = !disabled && !sending && !invalid && !!value.trim();
  const reduced = useReducedMotion();
  const symbol = sending ? "sending" : queued && !value ? "queued" : mode;
  const Icon = { send: ArrowUp, steer: ArrowUpRight, follow: ListPlus, sending: LoaderCircle, queued: Clock3 }[symbol];
  return <div className="island-editor" data-mode={mode}>
    <div className="relative min-w-0 flex-1">
      {!value && <span key={placeholder} className="island-prompt" aria-hidden="true">{placeholder}</span>}
      <Textarea rows={1} className="relative max-h-24 min-h-8 min-w-0 resize-none rounded-none border-0 px-0 py-1.5 text-sm leading-5 shadow-none focus-visible:ring-0 dark:bg-transparent"
        value={value} disabled={disabled} readOnly={sending} aria-invalid={invalid} aria-label={placeholder}
        onChange={event => {
          onChange(event.currentTarget.value);
          const input = event.nativeEvent as InputEvent;
          if (!reduced && !input.isComposing && input.inputType === "insertText") {
            event.currentTarget.animate([{ textShadow: "0 0 4px color-mix(in srgb, var(--island-ink) 42%, transparent)" }, { textShadow: "0 0 0 transparent" }],
              { duration: commandMotion.enter * 1000, easing: `cubic-bezier(${commandMotion.ease})` });
          }
        }}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat && canSend) onSend();
        }} />
    </div>
    <IconButton type="button" variant="default" className="relative overflow-clip rounded-full motion-reduce:transition-none"
      label={sendLabel} disabled={!canSend} aria-busy={sending} onClick={onSend}>
      <AnimatePresence initial={false}>
        <motion.span key={symbol} className="absolute" initial={reduced ? false : { y: 16, opacity: 0, scale: 0.6 }}
          animate={{ y: 0, opacity: 1, scale: 1 }} exit={reduced ? undefined : { y: -20, opacity: 0 }} transition={exchange}>
          <Icon className={sending ? "motion-safe:animate-spin" : undefined} strokeWidth={2.5} />
        </motion.span>
      </AnimatePresence>
    </IconButton>
  </div>;
}
