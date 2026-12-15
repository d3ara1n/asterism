import { Panel } from "../../shared/weave/Panel";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { Eye, EyeClosed, ListTree, Search, SquareArrowLeftEnter, SquareArrowRightExit, X } from "lucide-react";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { objectsMessages } from "../../messages/objects";
import { useI18n } from "../../shared/i18n";
import { useState } from "react";

import { useWorkbench } from "./context";
import { useModuleViews } from "../../modules/views";

/**
 * Each object appears once. Selection highlights only the currently focused object island; open-island state
 * is carried by the subtitle, leading icon tone, and trailing action. Clicking a row focuses an open island,
 * opens it when the canvas is hidden, or locates its card on the canvas otherwise.
 */
export function ObjectsPanel({ onClose }: { onClose: () => void }) {
  const i18n = useI18n();
  const { session, ready, canvas, islands, run } = useWorkbench();
  const registry = useModuleViews();
  const [query, setQuery] = useState("");
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const filterHidden = islands.canvasVisible && hiddenOnly;
  const hidden = new Set(session.views.filter(view => view.hidden).map(view => view.objectId));
  const search = query.trim().toLocaleLowerCase(i18n.locale);
  const objects = session.objects.filter(object => !object.retiring && (!filterHidden || hidden.has(object.id))
    && `${object.title} ${i18n.text(registry.resource(object.kind).label)}`.toLocaleLowerCase(i18n.locale).includes(search));
  return <Panel onClose={onClose} title={i18n.formatMessage(objectsMessages.objects)} compact toolbar={<>
    <SearchInput value={query} onChange={setQuery} label={i18n.formatMessage(objectsMessages.searchObjects)} />
    {islands.canvasVisible && <ToggleGroup type="single" variant="segmented" size="sm" className="w-full" aria-label={i18n.formatMessage(objectsMessages.objects)} value={hiddenOnly ? "hidden" : "all"} onValueChange={next => { if (next) setHiddenOnly(next === "hidden"); }}>
      <ToggleGroupItem value="all" className="flex-1">{i18n.formatMessage(commonMessages.all)}</ToggleGroupItem>
      <ToggleGroupItem value="hidden" className="flex-1">{i18n.formatMessage(objectsMessages.hiddenObjects)}</ToggleGroupItem>
    </ToggleGroup>}
  </>}>
    {objects.length > 0 ? <div className="space-y-0.5">{objects.map(object => {
      const descriptor = registry.resource(object.kind);
      const inIsland = islands.openObjects.has(object.id);
      const focused = islands.focusedObjectId === object.id;
      const isHidden = hidden.has(object.id);
      const openInIsland = inIsland || !islands.canvasVisible;
      const status = [
        i18n.text(descriptor.label),
        ...(inIsland ? [i18n.text(objectsMessages.inIsland)] : []),
        ...(islands.canvasVisible && isHidden ? [i18n.text(objectsMessages.cardHidden)] : []),
      ].join(" · ");
      const openActionLabel = inIsland
        ? i18n.formatMessage(objectsMessages.focusIsland, { title: object.title })
        : islands.canvasVisible
          ? i18n.formatMessage(objectsMessages.locateObject, { title: object.title })
          : i18n.text(objectsMessages.openInIsland);
      return <ListRow key={object.id} variant="navigation" selected={focused} className="h-auto [--list-row-x:--spacing(2)] [--list-row-y:--spacing(1.5)]"
        title={<>
          <span className="block truncate leading-5">{object.title}</span>
          <span className="type-caption block truncate leading-4 font-normal">{status}</span>
        </>}
        media={<span className={inIsland ? undefined : "text-muted-foreground"} aria-hidden="true">{descriptor.icon}</span>}
        buttonProps={{
          "aria-label": openActionLabel,
          onMouseDown: event => { if (event.button === 1) event.preventDefault(); },
          onAuxClick: event => {
            if (event.button !== 1 || !ready) return;
            event.preventDefault();
            islands.openObject(object.id, null, { focus: false });
          },
        }}
        disabled={!ready} onOpen={(_origin, event) => {
          const background = event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey;
          if (background) islands.openObject(object.id, null, { focus: false });
          else if (openInIsland) islands.openObject(object.id, null);
          else void canvas.locateObjects([object.id], { select: true });
        }}
        actions={<>
          {inIsland
            ? <IconButton size="icon-xs" disabled={!ready}
                label={i18n.text(islands.canvasVisible ? objectsMessages.returnToCard : objectsMessages.closeIsland)}
                onClick={() => { islands.closeObject(object.id); }}>
                {islands.canvasVisible ? <SquareArrowLeftEnter /> : <X />}
              </IconButton>
            : <IconButton size="icon-xs" disabled={!ready}
                label={i18n.text(objectsMessages.openInIsland)}
                onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
                onAuxClick={event => {
                  if (event.button !== 1 || !ready) return;
                  event.preventDefault();
                  islands.openObject(object.id, null, { focus: false });
                }}
                onClick={event => {
                  const focus = !(event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey);
                  islands.openObject(object.id, null, { focus });
                }}>
                <SquareArrowRightExit />
              </IconButton>}
          {islands.canvasVisible && <IconButton size="icon-xs" disabled={!ready}
            label={i18n.formatMessage(isHidden ? objectsMessages.showCard : objectsMessages.hideCard, { title: object.title })}
            onClick={() => { void run({ type: "view.set", sessionId: session.id, objectId: object.id, hidden: !isHidden }); }}>
            {isHidden ? <EyeClosed /> : <Eye />}
          </IconButton>}
        </>} />;
    })}</div> : <EmptyState icon={session.objects.length ? <Search /> : <ListTree />}
      label={session.objects.length ? i18n.formatMessage(commonMessages.noMatches) : i18n.formatMessage(objectsMessages.noObjects)}
      className="py-6" />}
  </Panel>;
}
