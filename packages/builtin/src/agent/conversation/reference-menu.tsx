import { motion, useIsPresent, useReducedMotion } from "motion/react";
import { commandMotionStyle, commandResizeTransition, commandSurfaceMotion, useCommandContentHeight, useCommandPageMotion, useReferenceSessions, TooltipHint, VirtualList, Badge, commonMessages, cn } from "@asterism-app/sdk/ui";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { VirtualizerHandle } from "virtua";
import { BookOpen, ChevronLeft, ChevronRight, Link2, MessagesSquare, Shapes } from "lucide-react";
import { useI18n, useRendererCalls, useRendererObject, useRendererResources, useSessionRead, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { resourceUrl, sessionUrl, skillUrl, type ResourceSnapshot } from "@asterism-app/sdk/contracts";
import { SkillList } from "../../skills/contract";
import { skillsMessages } from "../../messages/skills";
import { conversationMessages as messages } from "../../messages/conversation";
import { menuRows, type MenuCategory, type MenuRow, type MenuSkill, type MenuView } from "./reference-menu-model";
import { useReferenceTargets } from "./reference-targets";
import shared from "../../shared/shared.module.css";
import styles from "./composer.module.css";

/** Keyboard input forwarded from the editor while the menu is open; focus stays in the editor. */
export interface ReferenceMenuHandle {
  keyDown(event: KeyboardEvent): boolean;
}

const rowHeight = 40;
const maxListHeight = 7 * rowHeight;

export function ReferenceMenu({ ref, listId, query, composing, onNavigate, onSelect, onActiveChange }: {
  ref: Ref<ReferenceMenuHandle>; listId: string; query: string; composing: boolean;
  onNavigate(scope: boolean): void;
  onSelect(label: string, href: string): void;
  onActiveChange(id: string | null): void;
}) {
  const i18n = useI18n(), calls = useRendererCalls(), descriptions = useRendererResources(), object = useRendererObject();
  const present = useIsPresent();
  const sessions = useReferenceSessions();
  const reducedMotion = useReducedMotion();
  const [skills, setSkills] = useState<{ items: readonly MenuSkill[]; failed: boolean }>();
  const [view, setView] = useState<MenuView>({ level: "root" });
  const list = useRef<VirtualizerHandle>(null);
  const receiver = object.ref;
  const readLinks = useCallback((snapshot: RendererSessionSnapshot, signal: AbortSignal) =>
    snapshot.resources.linkedTo(receiver, { signal }), [receiver]);
  const links = useSessionRead(present ? object.session.snapshot() : null, readLinks);

  // Presence can reverse an exit before unmounting; each opening starts at the root with fresh catalogs.
  useEffect(() => {
    if (!present) return;
    setSkills(undefined);
    setView({ level: "root" });
    setActiveState({ key: "", index: 0 });
    const controller = new AbortController();
    const { signal } = controller;
    void calls.invoke(SkillList, { receiver: { ...receiver } }, { signal }).then(items => {
      if (!signal.aborted) setSkills({ items, failed: false });
    }, () => { if (!signal.aborted) setSkills({ items: [], failed: true }); });
    return () => controller.abort();
  }, [calls, present, receiver]);

  const selected = view.level === "resource" ? links.data?.find(resource => resource.ref.id === view.id) : undefined;
  const provider = selected ? descriptions.get(selected.ref.kind).referenceTargets : undefined;
  const targets = useReferenceTargets(present ? provider : undefined, selected?.ref, query, composing, calls);
  const rows: MenuRow[] = view.level === "resource"
    ? targets.status === "ready" ? targets.items.map(target => ({ kind: "target", target })) : []
    : menuRows(view, query, skills?.items ?? [], links.data ?? [], sessions);
  const page = view.level === "resource" ? `resource:${view.id}` : view.level === "category" ? view.category : "root";
  const rowsKey = `${page}\u0000${query}`;
  const [activeState, setActiveState] = useState({ key: rowsKey, index: 0 });
  const body = useCommandPageMotion<HTMLDivElement>(page, view.level === "resource" ? 2 : view.level === "category" ? 1 : 0);
  const { ref: contentRef, height } = useCommandContentHeight(rowsKey);
  const active = rows.length ? Math.min(activeState.key === rowsKey ? activeState.index : 0, rows.length - 1) : -1;
  const activeRow = active >= 0 ? rows[active] : undefined;
  const optionId = (index: number) => `${listId}-${index}`;
  const setActive = (index: number) => setActiveState({ key: rowsKey, index });
  const activeId = active >= 0 ? optionId(active) : null;
  useEffect(() => {
    if (active >= 0) list.current?.scrollToIndex(active, { align: "nearest" });
    onActiveChange(present ? activeId : null);
  }, [active, activeId, onActiveChange, present, rowsKey]);
  useEffect(() => () => onActiveChange(null), [onActiveChange]);

  const navigate = (next: MenuView) => {
    setView(next);
    onNavigate(next.level === "resource");
  };
  const back = () => navigate(view.level === "resource" && view.back === "resources"
    ? { level: "category", category: "resources" } : { level: "root" });
  const enterResource = (resource: ResourceSnapshot) => navigate({ level: "resource", id: resource.ref.id,
    back: view.level === "root" ? "root" : "resources" });
  const activate = (row: MenuRow) => {
    switch (row.kind) {
      case "category": navigate({ level: "category", category: row.category }); break;
      case "skill": onSelect(row.skill.name, skillUrl(row.skill.name)); break;
      case "resource": onSelect(row.resource.title, resourceUrl(row.resource.ref.id, "")); break;
      case "session": onSelect(row.session.title, sessionUrl(row.session.id)); break;
      case "target":
        if (selected) onSelect(`${selected.title}:${row.target.label}`, resourceUrl(selected.ref.id, row.target.location));
        break;
    }
  };
  const relevant = view.level === "root" ? (query.trim() ? "all" : "none") : view.level === "category" ? view.category : "targets";
  const loading = (relevant === "skills" || relevant === "all") && !skills
    || (relevant === "resources" || relevant === "all") && links.status === "loading"
    || relevant === "targets" && (links.status === "loading" || targets.status === "loading");
  const failed = (relevant === "skills" || relevant === "all") && skills?.failed
    || (relevant === "resources" || relevant === "all") && links.status === "error"
    || relevant === "targets" && (targets.status === "error" || (links.status !== "loading" && !provider));

  useImperativeHandle(ref, () => ({
    keyDown(event) {
      if (!present || composing || event.isComposing) return false;
      if (event.key === "Enter" && (event.ctrlKey || event.shiftKey || event.metaKey)) return false;
      if (view.level !== "root" && !query.trim() && (event.key === "ArrowLeft" || event.key === "Backspace")) { back(); return true; }
      if (activeRow) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          setActive((active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") { activate(activeRow); return true; }
        if (event.key === "ArrowRight") {
          if (activeRow.kind === "category") { activate(activeRow); return true; }
          if (activeRow.kind === "resource" && descriptions.get(activeRow.resource.ref.kind).referenceTargets) {
            enterResource(activeRow.resource); return true;
          }
        }
      }
      // Inside a resource, Enter is for selection even when there is no result to select.
      return (event.key === "Enter" && (loading || view.level === "resource")) || (event.key === "Tab" && loading);
    },
  }));

  const categoryLabel = (category: MenuCategory) => i18n.text({
    skills: skillsMessages.category, resources: messages.referenceResources, sessions: messages.referenceSessions,
  }[category]);
  const categoryIcon = (category: MenuCategory) => category === "skills" ? <BookOpen size={16} className={styles.skillCategoryIcon} />
    : category === "sessions" ? <MessagesSquare size={16} className={shared.shrinkMuted} /> : <Shapes size={16} className={shared.shrinkMuted} />;
  const presentRow = (row: MenuRow) => {
    switch (row.kind) {
      case "category": return { key: row.category, icon: categoryIcon(row.category), label: categoryLabel(row.category) };
      case "skill": return { key: row.skill.name, icon: categoryIcon("skills"), label: row.skill.name, detail: row.skill.description };
      case "session": return { key: row.session.id, icon: categoryIcon("sessions"), label: row.session.title, detail: row.session.folderName };
      case "resource": {
        const description = descriptions.get(row.resource.ref.kind);
        return { key: row.resource.ref.id, icon: description.icon, label: row.resource.title, detail: i18n.text(description.label),
          browsable: !!description.referenceTargets };
      }
      case "target": return { key: row.target.location, icon: <Link2 size={16} className={shared.muted} />, label: row.target.label,
        detail: row.target.detail && i18n.text(row.target.detail) };
    }
  };
  const title = view.level === "category" ? categoryLabel(view.category) : selected?.title ?? i18n.text(messages.referenceResources);
  const hint = loading ? commonMessages.loading : failed ? messages.referenceUnavailable
    : provider?.kind === "search" && targets.status === "idle" ? provider.prompt ?? messages.referenceSearchHint : commonMessages.noMatches;
  return <motion.div className={cn("surface-floating", styles.referenceMenu)}
    {...commandSurfaceMotion(!!reducedMotion, "top")}
    inert={!present} aria-hidden={!present || undefined}
    style={{ ...commandMotionStyle, boxSizing: "content-box", height, transition: reducedMotion ? "none" : commandResizeTransition }}
    onMouseDown={event => event.preventDefault()}>
    <div ref={contentRef} className={styles.referenceMenuContent} style={height === undefined ? undefined : { position: "absolute", bottom: 0 }}>
      <div ref={body}>
        {view.level !== "root" && <div className={styles.referenceMenuHeader}>
          <TooltipHint content={i18n.text(commonMessages.back)}><button type="button" tabIndex={-1} aria-label={i18n.text(commonMessages.back)}
            className={styles.referenceBackButton}
            onClick={back}><ChevronLeft size={16} /></button></TooltipHint>
          {view.level === "category" ? categoryIcon(view.category) : selected && descriptions.get(selected.ref.kind).icon}
          <span className={cn("type-label", shared.truncate)}>{title}</span>
        </div>}
        {!rows.length
          ? <p id={listId} className={cn("type-caption", styles.referenceEmpty)} role="status">{i18n.text(hint)}</p>
          // Padding sits outside the virtualized viewport so its height equals the rows' total and never scrolls early.
          : <div className={styles.referenceListWrap}><VirtualList ref={list} data={rows} itemSize={rowHeight}
            viewportProps={{ id: listId, role: "listbox", "aria-label": i18n.text(messages.referenceMenu) }}
            style={{ height: Math.min(rows.length * rowHeight, maxListHeight) }}>
            {(row, index) => {
              const { icon, label, detail, key, browsable } = presentRow(row);
              return <div key={`${row.kind}:${key}`} id={optionId(index)} role="option" aria-selected={index === active}
                style={{ height: rowHeight }}
                className={cn(styles.referenceOption, index === active && styles.referenceOptionActive)}
                onPointerMove={() => { if (index !== active) setActive(index); }} onClick={() => activate(row)}>
                <span className={shared.shrink}>{icon}</span>
                <TooltipHint content={detail || label}><span className={styles.referenceOptionText}>
                  <span className={cn(styles.referenceOptionLabel, row.kind !== "category" && styles.referenceOptionLabelStrong)} translate={row.kind === "category" ? undefined : "no"}>{label}</span>
                  {detail && <span className={cn("type-caption", styles.referenceOptionDetail)}>{detail}</span>}
                </span></TooltipHint>
                {row.kind === "skill" && row.skill["disable-model-invocation"] && <Badge variant="secondary" className={styles.manualOnlyBadge}>
                  {i18n.text(skillsMessages.manualOnly)}
                </Badge>}
                {row.kind === "category" && <>
                  <span className={cn("type-caption", shared.tabular)}>{row.count}</span><ChevronRight size={16} className={shared.shrinkMuted} />
                </>}
                {row.kind === "resource" && browsable && <TooltipHint content={i18n.formatMessage(messages.referenceEnterResource, { name: label })}>
                  <button type="button" tabIndex={-1} aria-label={i18n.formatMessage(messages.referenceEnterResource, { name: label })}
                    className={styles.referenceEnterButton}
                    onClick={event => { event.stopPropagation(); enterResource(row.resource); }}><ChevronRight size={16} /></button>
                </TooltipHint>}
              </div>;
            }}
          </VirtualList></div>}
        {targets.status === "ready" && targets.limited && <p role="status" className={cn("type-caption", styles.referenceStatus)}>{i18n.text(provider?.kind === "search" && provider.refineHint ? provider.refineHint : messages.referenceSearchLimited)}</p>}
        {!!rows.length && failed && <p role="status" className={cn("type-caption", styles.referenceStatus)}>{i18n.text(messages.referenceUnavailable)}</p>}
      </div>
    </div>
  </motion.div>;
}
