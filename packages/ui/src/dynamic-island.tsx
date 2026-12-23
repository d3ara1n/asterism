import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowUp, CircleQuestionMark } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import type { IslandComposerProps, IslandLineProps, IslandMessageProps, IslandOrbitProps } from "@asterism-app/sdk/ui";
import { commandMotion } from "./command-motion";
import { IconButton } from "./ui/icon-button";
import { MessageScroller, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "./ui/message-scroller";
import { StatusIcon } from "./ui/status";
import { Textarea } from "./ui/textarea";
import { cn } from "./utils";

export function IslandOrbit({ state }: IslandOrbitProps) {
  if (state === "waiting" || state === "idle" || state === "success" || state === "error") {
    const tone = state === "waiting" ? "warning" : state === "idle" ? "neutral" : state;
    return <StatusIcon tone={tone} icon={state === "waiting" ? CircleQuestionMark : undefined} className="size-[20px] shrink-0" />;
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-[20px] shrink-0 fill-current",
    state === "thinking" ? "text-violet-300" : state === "writing" ? "text-teal-300" : "text-sky-300")}>
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" opacity=".3" />
    <g className={cn("origin-center motion-safe:animate-spin", state === "thinking" && "[animation-duration:2s]")}>
      <path d="M3 12a9 9 0 0 1 9-9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="12" cy="3" r="3" opacity=".26" />
      <circle cx="12" cy="3" r="2" />
      <circle cx="12" cy="21" r="1.5" />
    </g>
    {state === "thinking" ? <path d="M12 7Q13 11 17 12Q13 13 12 17Q11 13 7 12Q11 11 12 7" className="motion-safe:animate-pulse" />
      : state === "writing" ? <path d="M8 12h1m2.5 0h1m2.5 0h1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      : <circle cx="12" cy="12" r="2.5" />}
  </svg>;
}

const exchange = { duration: commandMotion.enter, ease: commandMotion.ease };
const centered = { y: 0, rotateX: 0, opacity: 1, filter: "blur(0px)", clipPath: "inset(0% 0% 0% 0%)" };
const lineMotion = {
  enter: (reveal: boolean) => reveal ? { ...centered, clipPath: "inset(0% 0% 0% 100%)" }
    : { ...centered, y: "80%", rotateX: -65, opacity: 0, filter: "blur(3px)" },
  center: centered,
  exit: (reveal: boolean) => reveal ? { clipPath: "inset(0% 100% 0% 0%)" }
    : { y: "-80%", rotateX: 65, opacity: 0, filter: "blur(3px)" },
};

function StreamTail({ text }: { text: string }) {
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
    <span ref={content} className="block w-max ease-(--ease-out)">{text}</span>
  </span>;
}

export function IslandLine({ identity, text, mode = "flip" }: IslandLineProps) {
  const reduced = useReducedMotion();
  const reveal = mode === "reveal";
  return <span className="grid min-w-0 flex-1 overflow-clip whitespace-nowrap [perspective:180px]">
    <AnimatePresence initial={false} custom={reveal}>
      <motion.span key={identity} className="col-start-1 row-start-1 min-w-0 truncate" variants={lineMotion}
        custom={reveal} initial={reduced ? false : "enter"} animate="center" exit={reduced ? undefined : "exit"} transition={exchange}>
        {mode === "stream" ? <StreamTail text={text} /> : text}
      </motion.span>
    </AnimatePresence>
  </span>;
}

function Bubble({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div inert={!present} className="w-fit max-w-[96%] rounded-2xl rounded-bl-md bg-white/10">
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller className="h-auto">
        <MessageScrollerViewport preserveScrollOnPrepend={false}
          className="h-auto max-h-[180px] select-text focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-ring">
          <MessageScrollerContent className="gap-0 px-3 py-2 wrap-anywhere">{children}</MessageScrollerContent>
        </MessageScrollerViewport>
      </MessageScroller>
    </MessageScrollerProvider>
  </div>;
}

export function IslandMessage({ identity, children }: IslandMessageProps) {
  const reduced = useReducedMotion();
  return <div className="relative min-w-0 overflow-clip">
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={identity} initial={reduced ? false : { y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        exit={reduced ? undefined : { y: -24, opacity: 0 }} transition={exchange}>
        <Bubble>{children}</Bubble>
      </motion.div>
    </AnimatePresence>
  </div>;
}

export function IslandComposer({ value, onChange, onSend, placeholder, sendLabel, disabled }: IslandComposerProps) {
  const canSend = !disabled && !!value.trim();
  return <div className="flex items-end gap-1 rounded-[1.25rem] border border-white/15 bg-white/10 p-1 pl-3 focus-within:border-ring">
    <Textarea rows={1} className="max-h-24 min-h-8 min-w-0 flex-1 resize-none rounded-none border-0 px-0 py-1.5 text-sm leading-5 shadow-none focus-visible:ring-0 dark:bg-transparent"
      value={value} disabled={disabled} placeholder={placeholder} aria-label={placeholder}
      onChange={event => onChange(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        if (!event.repeat && canSend) onSend();
      }} />
    <IconButton type="button" variant="default" className="rounded-full motion-reduce:transition-none"
      label={sendLabel} disabled={!canSend} onClick={onSend}>
      <ArrowUp strokeWidth={2.5} />
    </IconButton>
  </div>;
}
