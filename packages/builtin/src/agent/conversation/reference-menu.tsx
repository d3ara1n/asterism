import { useIsPresent } from "motion/react";
import { useReferenceSessions, TooltipHint, Badge, commonMessages, cn } from "@asterism-app/sdk/ui";
import { useCallback, useEffect, useState, type Ref } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Link2, MessagesSquare, Shapes } from "lucide-react";
import { useI18n, useRendererCalls, useRendererObject, useRendererResources, useSessionRead, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { resourceUrl, sessionUrl, skillUrl, type ResourceSnapshot } from "@asterism-app/sdk/contracts";
import { SkillList } from "../../skills/contract";
import { skillsMessages } from "../../messages/skills";
import { conversationMessages as messages } from "../../messages/conversation";
import { SuggestionMenu, type SuggestionMenuHandle } from "../../shared/suggestion-menu";
import { menuRows, type MenuCategory, type MenuRow, type MenuSkill, type MenuView } from "./reference-menu-model";
import { useReferenceTargets } from "./reference-targets";
import shared from "../../shared/shared.module.css";
import styles from "./composer.module.css";

export function ReferenceMenu({ ref, listId, query, composing, onNavigate, onSelect, onActiveChange }: {
  ref: Ref<SuggestionMenuHandle>; listId: string; query: string; composing: boolean;
  onNavigate(scope: boolean): void;
  onSelect(label: string, href: string): void;
  onActiveChange(id: string | null): void;
}) {
  const i18n = useI18n(), calls = useRendererCalls(), descriptions = useRendererResources(), object = useRendererObject();
  const present = useIsPresent();
  const sessions = useReferenceSessions();
  const [skills, setSkills] = useState<{ items: readonly MenuSkill[]; failed: boolean }>();
  const [view, setView] = useState<MenuView>({ level: "root" });
  const receiver = object.ref;
  const readLinks = useCallback((snapshot: RendererSessionSnapshot, signal: AbortSignal) =>
    snapshot.resources.linkedTo(receiver, { signal }), [receiver]);
  const links = useSessionRead(present ? object.session.snapshot() : null, readLinks);

  // Presence can reverse an exit before unmounting; each opening starts at the root with fresh catalogs.
  useEffect(() => {
    if (!present) return;
    setSkills(undefined);
    setView({ level: "root" });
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

  const onUnhandledKey = (event: KeyboardEvent, activeRow: MenuRow | undefined) => {
    if (view.level !== "root" && !query.trim() && (event.key === "ArrowLeft" || event.key === "Backspace")) { back(); return true; }
    if (event.key === "ArrowRight") {
      if (activeRow?.kind === "category") { activate(activeRow); return true; }
      if (activeRow?.kind === "resource" && descriptions.get(activeRow.resource.ref.kind).referenceTargets) {
        enterResource(activeRow.resource); return true;
      }
    }
    // Inside a resource, Enter is for selection even when there is no result to select.
    return (event.key === "Enter" && (loading || view.level === "resource")) || (event.key === "Tab" && loading);
  };

  const categoryLabel = (category: MenuCategory) => i18n.text({
    skills: skillsMessages.category, resources: messages.referenceResources, sessions: messages.referenceSessions,
  }[category]);
  const categoryIcon = (category: MenuCategory) => category === "skills" ? <BookOpen size={16} className={styles.skillCategoryIcon} />
    : category === "sessions" ? <MessagesSquare size={16} className={shared.shrinkMuted} /> : <Shapes size={16} className={shared.shrinkMuted} />;
  const presentRow = (row: MenuRow) => {
    switch (row.kind) {
      case "category": return { key: `category:${row.category}`, group: true, icon: categoryIcon(row.category),
        label: categoryLabel(row.category), trailing: <>
          <span className={cn("type-caption", shared.tabular)}>{row.count}</span><ChevronRight size={16} className={shared.shrinkMuted} />
        </> };
      case "skill": return { key: `skill:${row.skill.name}`, icon: categoryIcon("skills"), label: row.skill.name, detail: row.skill.description,
        trailing: row.skill["disable-model-invocation"] && <Badge variant="secondary" className={styles.manualOnlyBadge}>
          {i18n.text(skillsMessages.manualOnly)}
        </Badge> };
      case "session": return { key: `session:${row.session.id}`, icon: categoryIcon("sessions"), label: row.session.title, detail: row.session.folderName };
      case "resource": {
        const description = descriptions.get(row.resource.ref.kind);
        return { key: `resource:${row.resource.ref.id}`, icon: description.icon, label: row.resource.title, detail: i18n.text(description.label),
          trailing: description.referenceTargets && <TooltipHint content={i18n.formatMessage(messages.referenceEnterResource, { name: row.resource.title })}>
            <button type="button" tabIndex={-1} aria-label={i18n.formatMessage(messages.referenceEnterResource, { name: row.resource.title })}
              className={styles.referenceEnterButton}
              onClick={event => { event.stopPropagation(); enterResource(row.resource); }}><ChevronRight size={16} /></button>
          </TooltipHint> };
      }
      case "target": return { key: `target:${row.target.location}`, icon: <Link2 size={16} className={shared.muted} />, label: row.target.label,
        detail: row.target.detail && i18n.text(row.target.detail) };
    }
  };
  const title = view.level === "category" ? categoryLabel(view.category) : selected?.title ?? i18n.text(messages.referenceResources);
  const hint = loading ? commonMessages.loading : failed ? messages.referenceUnavailable
    : provider?.kind === "search" && targets.status === "idle" ? provider.prompt ?? messages.referenceSearchHint : commonMessages.noMatches;
  const header = view.level !== "root" && <div className={styles.referenceMenuHeader}>
    <TooltipHint content={i18n.text(commonMessages.back)}><button type="button" tabIndex={-1} aria-label={i18n.text(commonMessages.back)}
      className={styles.referenceBackButton} onClick={back}><ChevronLeft size={16} /></button></TooltipHint>
    {view.level === "category" ? categoryIcon(view.category) : selected && descriptions.get(selected.ref.kind).icon}
    <span className={cn("type-label", shared.truncate)}>{title}</span>
  </div>;
  const footer = <>
    {targets.status === "ready" && targets.limited && <p role="status" className={cn("type-caption", styles.referenceStatus)}>{i18n.text(provider?.kind === "search" && provider.refineHint ? provider.refineHint : messages.referenceSearchLimited)}</p>}
    {!!rows.length && failed && <p role="status" className={cn("type-caption", styles.referenceStatus)}>{i18n.text(messages.referenceUnavailable)}</p>}
  </>;
  return <SuggestionMenu ref={ref} listId={listId} label={i18n.text(messages.referenceMenu)} query={query} composing={composing}
    page={page} depth={view.level === "resource" ? 2 : view.level === "category" ? 1 : 0}
    rows={rows} presentRow={presentRow} hint={i18n.text(hint)} header={header} footer={footer}
    onActiveChange={onActiveChange} onSelect={activate} onUnhandledKey={onUnhandledKey} />;
}
