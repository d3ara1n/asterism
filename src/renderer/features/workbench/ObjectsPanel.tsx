import { Panel } from "../../shared/weave/Panel";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { Eye, EyeClosed, SquareArrowLeftEnter, SquareArrowRightExit, X } from "lucide-react";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { objectsMessages } from "../../messages/objects";
import { useI18n } from "../../shared/i18n";
import { useState } from "react";

import { useWorkbench } from "./context";
import { useModuleViews } from "../../modules/views";

/** Each object appears once; rows reflect open-island state and open, focus, locate, or close its island. */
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
    {islands.canvasVisible && <ToggleGroup type="single" variant="segmented" size="sm" aria-label={i18n.formatMessage(objectsMessages.objects)} value={hiddenOnly ? "hidden" : "all"} onValueChange={next => { if (next) setHiddenOnly(next === "hidden"); }}>
      <ToggleGroupItem value="all">{i18n.formatMessage(commonMessages.all)}</ToggleGroupItem>
      <ToggleGroupItem value="hidden">{i18n.formatMessage(objectsMessages.hiddenObjects)}</ToggleGroupItem>
    </ToggleGroup>}
  </>}>
    {objects.map(object => {
      const descriptor = registry.resource(object.kind);
      const inIsland = islands.openObjects.has(object.id);
      const isHidden = hidden.has(object.id);
      const status = [
        i18n.text(descriptor.label),
        ...(inIsland ? [i18n.text(objectsMessages.inIsland)] : []),
        ...(islands.canvasVisible && isHidden ? [i18n.text(objectsMessages.cardHidden)] : []),
      ].join(" · ");
      const openActionLabel = islands.canvasVisible
        ? i18n.formatMessage(objectsMessages.locateObject, { title: object.title })
        : inIsland
          ? i18n.formatMessage(objectsMessages.focusIsland, { title: object.title })
          : i18n.text(objectsMessages.openInIsland);
      return <ListRow key={object.id} variant="navigation" selected={inIsland} className="h-auto [--list-row-x:--spacing(2)] [--list-row-y:--spacing(1.5)]"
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
          else if (islands.canvasVisible) void canvas.locateObjects([object.id], { select: true });
          else islands.openObject(object.id, null);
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
    })}
    {!objects.length && <p className="type-caption px-2 py-6 text-center">{session.objects.length ? i18n.formatMessage(commonMessages.noMatches) : i18n.formatMessage(objectsMessages.noObjects)}</p>}
  </Panel>;
}
