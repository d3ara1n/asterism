import { motion, useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { VirtualizerHandle } from "virtua";
import { commandMotionStyle, commandResizeTransition, commandSurfaceMotion, useCommandContentHeight,
  useCommandPageMotion, TooltipHint, VirtualList, cn } from "@asterism-app/sdk/ui";
import shared from "./shared.module.css";
import styles from "./suggestion-menu.module.css";

/** The editor retains focus and forwards keys before handling its own shortcuts. */
export interface SuggestionMenuHandle {
  keyDown(event: KeyboardEvent): boolean;
}

interface SuggestionOption {
  key: string;
  icon: ReactNode;
  label: string;
  detail?: string | null;
  group?: boolean;
  trailing?: ReactNode;
}

const rowHeight = 40;
const maxListHeight = 7 * rowHeight;

export function SuggestionMenu<T>({ ref, listId, label, query, composing, rows, presentRow, onSelect, onActiveChange,
  hint, page = "root", depth = 0, header, footer, onUnhandledKey }: {
  ref: Ref<SuggestionMenuHandle>;
  listId: string;
  label: string;
  query: string;
  composing: boolean;
  rows: readonly T[];
  presentRow(row: T): SuggestionOption;
  onSelect(row: T): void;
  onActiveChange(id: string | null): void;
  hint: string;
  page?: string;
  depth?: number;
  header?: ReactNode;
  footer?: ReactNode;
  onUnhandledKey?(event: KeyboardEvent, active: T | undefined): boolean;
}) {
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const list = useRef<VirtualizerHandle>(null);
  const rowsKey = `${page}\u0000${query}`;
  const [activeState, setActiveState] = useState({ key: rowsKey, index: 0 });
  const body = useCommandPageMotion<HTMLDivElement>(page, depth);
  const { ref: contentRef, height } = useCommandContentHeight(rowsKey);
  const active = rows.length ? Math.min(activeState.key === rowsKey ? activeState.index : 0, rows.length - 1) : -1;
  const activeRow = active >= 0 ? rows[active] : undefined;
  const optionId = (index: number) => `${listId}-${index}`;
  const setActive = (index: number) => setActiveState({ key: rowsKey, index });
  const activeId = active >= 0 ? optionId(active) : null;
  useEffect(() => {
    if (present) setActiveState({ key: "", index: 0 });
  }, [present]);
  useEffect(() => {
    if (active >= 0) list.current?.scrollToIndex(active, { align: "nearest" });
    onActiveChange(present ? activeId : null);
  }, [active, activeId, onActiveChange, present, rowsKey]);
  useEffect(() => () => onActiveChange(null), [onActiveChange]);

  useImperativeHandle(ref, () => ({
    keyDown(event) {
      if (!present || composing || event.isComposing) return false;
      if (event.key === "Enter" && (event.ctrlKey || event.shiftKey || event.metaKey)) return false;
      if (activeRow !== undefined) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          setActive((active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") { onSelect(activeRow); return true; }
      }
      return onUnhandledKey?.(event, activeRow) ?? false;
    },
  }));

  return <motion.div className={cn("surface-floating", styles.referenceMenu)}
    {...commandSurfaceMotion(!!reducedMotion, "top")}
    inert={!present} aria-hidden={!present || undefined}
    style={{ ...commandMotionStyle, boxSizing: "content-box", height, transition: reducedMotion ? "none" : commandResizeTransition }}
    onMouseDown={event => event.preventDefault()}>
    <div ref={contentRef} className={styles.referenceMenuContent} style={height === undefined ? undefined : { position: "absolute", bottom: 0 }}>
      <div ref={body}>
        {header}
        {!rows.length
          ? <p id={listId} className={cn("type-caption", styles.referenceEmpty)} role="status">{hint}</p>
          // Padding sits outside the virtualized viewport so its height equals the rows' total and never scrolls early.
          : <div className={styles.referenceListWrap}><VirtualList ref={list} data={rows} itemSize={rowHeight}
            viewportProps={{ id: listId, role: "listbox", "aria-label": label }}
            style={{ height: Math.min(rows.length * rowHeight, maxListHeight) }}>
            {(row, index) => {
              const { icon, label, detail, key, group, trailing } = presentRow(row);
              return <div key={key} id={optionId(index)} role="option" aria-selected={index === active}
                style={{ height: rowHeight }}
                className={cn(styles.referenceOption, index === active && styles.referenceOptionActive)}
                onPointerMove={() => { if (index !== active) setActive(index); }} onClick={() => onSelect(row)}>
                <span className={shared.shrink}>{icon}</span>
                <TooltipHint content={detail || label}><span className={styles.referenceOptionText}>
                  <span className={cn(styles.referenceOptionLabel, !group && styles.referenceOptionLabelStrong)} translate={group ? undefined : "no"}>{label}</span>
                  {detail && <span className={cn("type-caption", styles.referenceOptionDetail)}>{detail}</span>}
                </span></TooltipHint>
                {trailing}
              </div>;
            }}
          </VirtualList></div>}
        {footer}
      </div>
    </div>
  </motion.div>;
}
