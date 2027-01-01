import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion, type Variants } from "motion/react";
import { TableOfContents } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages, Button, ScrollArea, Command, CommandEmpty, CommandInput, CommandItem, CommandList, Popover, PopoverAnchor, PopoverContent, PopoverTrigger, Tooltip, TooltipContent, TooltipTrigger, cn } from "@asterism-app/sdk/ui";
import { conversationMessages } from "../../messages/conversation";
import { messageSenderLabel } from "../message-presentation";
import { conversationTransition, immediateTransition } from "./motion";
import type { TimelineItem } from "./timeline";
import { readingPosition, timelineRow, type ConversationOutline, type InputPreview } from "./navigation";
import { reading, type Reading } from "./output-follow";
import shared from "../../shared/shared.module.css";
import styles from "./timeline.module.css";

export interface ConversationNavigationHandle {
  update(measured?: Reading): void;
  /** Scroll and flash only when the target input has a resident row. */
  jumpToInput(id: string, smooth?: boolean): boolean;
}

/** Navigation lands inputs this far below the viewport top so the floating pill does not cover them. */
const readingInset = 32;
/** Longer outlines gain a search field. */
const searchThreshold = 8;

function chapterLabel(input: InputPreview, index: number, i18n: ReturnType<typeof useI18n>) {
  const number = index + 1;
  return {
    id: input.id, number, preview: input.preview,
    sender: input.sender.kind === "user" ? "" : i18n.text(messageSenderLabel(input.sender)),
    summary: input.summary || i18n.formatMessage(conversationMessages.inputNumber, { number }),
  };
}

/** Content moving with the reading direction: later chapters enter from below, earlier ones from above. */
const swap: Variants = {
  enter: (direction: number) => ({ opacity: 0, y: 8 * direction }),
  center: { opacity: 1, y: 0 },
  exit: (direction: number) => ({ opacity: 0, y: -8 * direction }),
};

/** The outline owns numbering; only resident input rows participate in layout measurements. */
export function ConversationNavigation({ timeline, outline, scroll, rows, onSelect, onScrollTo, ref }: {
  timeline: readonly TimelineItem[];
  outline: ConversationOutline | undefined;
  scroll: RefObject<HTMLDivElement | null>;
  rows: RefObject<HTMLDivElement | null>;
  onSelect(id: string): void;
  onScrollTo(row: HTMLElement, inset: number, smooth: boolean): void;
  ref?: Ref<ConversationNavigationHandle>;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion() === true;
  const transition = reducedMotion ? immediateTransition : conversationTransition;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [past, setPast] = useState(false);
  const [direction, setDirection] = useState(1);
  const [highlighted, setHighlighted] = useState("");
  const [titleWidth, setTitleWidth] = useState<number>();
  const fill = useRef<HTMLSpanElement>(null);
  const outlineViewport = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastChapter = useRef(-1);

  const inputRows = useMemo(() => timeline.flatMap((item, index) =>
    item.kind === "message" ? [{ id: item.id, index }] : []), [timeline]);

  const update = useCallback((measured?: Reading) => {
    const element = scroll.current;
    const slots = rows.current;
    if (!element || !slots || !outline?.chapters.length) return;
    const { top, end } = measured ?? reading(element);
    const position = readingPosition(inputRows.length, index => timelineRow(slots, inputRows[index]!.index)!.offsetTop,
      top, Math.max(0, end), readingInset, outline);
    // Scroll progress writes the fill directly; React rerenders only when the chapter or its visibility changes.
    if (fill.current) {
      fill.current.hidden = position.progress === null;
      fill.current.style.transform = `scaleX(${position.progress ?? 0})`;
    }
    if (position.chapter !== lastChapter.current) {
      if (lastChapter.current >= 0) setDirection(position.chapter > lastChapter.current ? 1 : -1);
      lastChapter.current = position.chapter;
    }
    setActive(position.chapter);
    setPast(position.past);
  }, [outline, inputRows, scroll, rows]);
  const jumpToInput = useCallback((id: string, smooth = true) => {
    const input = inputRows.find(item => item.id === id);
    const row = input && rows.current && timelineRow(rows.current, input.index);
    if (!row) return false;
    setOpen(false);
    onScrollTo(row, readingInset, smooth && !reducedMotion);
    const surface = row.querySelector<HTMLElement>("[data-message-surface]");
    if (!surface) return true;
    const color = getComputedStyle(surface).getPropertyValue("--ring").trim() || "currentColor";
    surface.animate([
      { boxShadow: `0 0 0 2px ${color}` },
      { boxShadow: `0 0 0 ${reducedMotion ? 2 : 8}px transparent` },
    ], { duration: 900, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    return true;
  }, [inputRows, onScrollTo, rows, reducedMotion]);

  useImperativeHandle(ref, () => ({ update, jumpToInput }), [update, jumpToInput]);

  if (!outline?.chapters.length) return null;
  const { chapters } = outline;
  const currentIndex = Math.min(active, chapters.length - 1);
  const current = chapterLabel(chapters[currentIndex]!, currentIndex, i18n);
  const multiple = chapters.length > 1;
  const visible = multiple || past;
  const position = i18n.formatMessage(conversationMessages.outlinePosition, { current: current.number, total: chapters.length });
  const outlineLabel = i18n.text(conversationMessages.outline);
  const backLabel = i18n.text(conversationMessages.chapterStart);

  // Opening focuses the outline and centers the current input inside the outline's own viewport, without scrolling the conversation.
  const reveal = (event: Event) => {
    event.preventDefault();
    (search.current ?? outlineViewport.current)?.focus({ preventScroll: true });
    const container = outlineViewport.current;
    const item = container?.querySelector<HTMLElement>("[data-current]");
    if (!container || !item) return;
    const offset = item.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTop = offset - (container.clientHeight - item.offsetHeight) / 2;
  };

  return <div className={styles.navAnchor}
    inert={!visible} aria-hidden={!visible || undefined}>
    <Popover open={open} onOpenChange={next => { if (next) setHighlighted(current.id); setOpen(next); }}>
      <PopoverAnchor asChild>
        <div className={cn("surface-floating", styles.navPill, visible ? styles.navPillVisible : styles.navPillHidden)}>
          {/* Reading progress through the current input's replies; the transition smooths scroll steps and drains on chapter changes. */}
          <span ref={fill} aria-hidden="true" style={{ transform: "scaleX(0)" }}
            className={styles.navProgressFill} />
          {multiple && <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="sm" aria-label={`${outlineLabel}: ${position}`}
              className={styles.navCounterButton}>
              <TableOfContents />
              <span className={styles.navCounterValue}>
                <span className={styles.navCounterDigit}>
                  <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                    <motion.span key={current.number} custom={direction} variants={swap} initial="enter" animate="center" exit="exit"
                      transition={transition}>{current.number}</motion.span>
                  </AnimatePresence>
                </span>
                /{chapters.length}
              </span>
            </Button>
          </PopoverTrigger>}
          {/* Width animates through the grid track, so the pill grows from the counter into the title. */}
          <div className={cn(styles.navTitleReveal, past ? styles.navTitleRevealOpen : styles.navTitleRevealClosed)} inert={!past}>
            <div className={styles.navTitleInner}>
              {multiple && <span aria-hidden="true" className={styles.navDivider} />}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" aria-label={`${backLabel}: ${current.summary.slice(0, 240)}`}
                    className={styles.navTitleButton} onClick={() => onSelect(current.id)}>
                    {/* Titles swap with the reading direction while the slot eases to the new title's width. */}
                    <motion.span className={styles.navTitleSlot}
                      initial={false} animate={{ width: titleWidth ?? "auto" }} transition={transition}>
                      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                        <motion.span key={current.id} custom={direction} variants={swap} initial="enter" animate="center" exit="exit"
                          transition={transition} className={styles.navTitleSlide}>
                          <MeasuredTitle onWidth={setTitleWidth}>
                            {current.sender && <span className={shared.shrinkMuted}>{current.sender}</span>}
                            <span className={shared.truncate}>{current.summary}</span>
                          </MeasuredTitle>
                        </motion.span>
                      </AnimatePresence>
                    </motion.span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className={styles.navTooltip}>
                  <p className={styles.navTooltipPreview}>{current.preview}</p>
                  <p className={styles.navTooltipHint}>{backLabel}</p>
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </PopoverAnchor>
      <PopoverContent motionPreset="command" side="bottom" sideOffset={6} collisionPadding={12} aria-label={outlineLabel} onOpenAutoFocus={reveal}
        className={styles.outlinePopover}>
        <Command label={outlineLabel} value={highlighted} onValueChange={setHighlighted} loop
          filter={(_, query, keywords) => keywords?.join("\n").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ? 1 : 0}>
          {chapters.length > searchThreshold && <CommandInput ref={search} placeholder={i18n.text(conversationMessages.outlineSearch)} />}
          <ScrollArea className={styles.outlineScroll} viewportRef={outlineViewport} viewportProps={{ tabIndex: -1 }}
            viewportClassName={styles.outlineViewport}>
            <CommandList animateHeight={false} label={outlineLabel} className={styles.outlineList}>
              <CommandEmpty>{i18n.text(commonMessages.noMatches)}</CommandEmpty>
              <OutlineItems chapters={chapters} current={currentIndex} onSelect={id => { setOpen(false); onSelect(id); }} />
            </CommandList>
          </ScrollArea>
        </Command>
      </PopoverContent>
    </Popover>
  </div>;
}

/** Build the full set of command rows only while the popover is mounted. */
function OutlineItems({ chapters, current, onSelect }: {
  chapters: readonly InputPreview[]; current: number; onSelect(id: string): void;
}) {
  const i18n = useI18n();
  return chapters.map((input, index) => {
    const chapter = chapterLabel(input, index, i18n);
    const isCurrent = index === current;
    return <CommandItem key={chapter.id} value={chapter.id} keywords={[chapter.sender, chapter.preview]}
      data-current={isCurrent ? "" : undefined} aria-current={isCurrent ? "location" : undefined}
      onSelect={() => onSelect(chapter.id)}
      className={styles.outlineItem}>
      <span className={cn(styles.outlineNumber, isCurrent && styles.outlineNumberCurrent)}>{chapter.number}</span>
      <span className={shared.grow}>
        {chapter.sender && <span className={cn("type-label", styles.outlineSender)}>{chapter.sender}</span>}
        <span className={cn(styles.outlineSummary, isCurrent && styles.outlineSummaryCurrent)}>{chapter.summary}</span>
      </span>
      <span aria-hidden="true" className={cn(styles.outlineDot, !isCurrent && styles.outlineDotHidden)} />
    </CommandItem>;
  });
}

/**
 * Reports the title's intrinsic width while it is the present title; exiting titles stop reporting.
 * `w-max` keeps the measurement independent of the animated slot width, and the cap leaves room for the counter on narrow cards.
 */
function MeasuredTitle({ onWidth, children }: { onWidth(width: number): void; children: ReactNode }) {
  const present = useIsPresent();
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || !present) return;
    const observer = new ResizeObserver(([entry]) => {
      const size = entry?.borderBoxSize[0];
      if (size) onWidth(Math.ceil(size.inlineSize));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [present, onWidth]);
  return <span ref={element} className={styles.measuredTitle}>{children}</span>;
}
