import { useEffect, useRef, useState } from "react";
import { useI18n, useRendererCalls, useRendererObject } from "@asterism-app/sdk/renderer";
import { Check, List, ListTree, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { filesystemMessages } from "../messages/filesystem";
import { CommitDirectoryChanges, ReadLastCommitMessage } from "./editor-contract";
import type { TreeState, TreeStore } from "./tree-store";

const filterItem = "h-6 min-w-0 gap-1 px-2 text-xs";

/** Git commit composer, amend toggle, change filter, and stage/unstage toolbar for the Changes view. */
export function GitCommitPanel({
  store,
  state,
  gitActionBusy,
  onCommittingChange,
  onStageAll,
  onUnstageAll,
}: {
  store: TreeStore;
  state: TreeState;
  gitActionBusy: boolean;
  onCommittingChange?: (committing: boolean) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const object = useRendererObject();

  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [committing, setCommitting] = useState(false);
  const amendControllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => { amendControllerRef.current?.abort(); }, []);

  const gitBusy = gitActionBusy || committing;
  const stageAndCommit = !amend && state.stagedCount === 0 && state.unstagedCount > 0;
  const canSubmitCommit = !gitBusy && commitMessage.trim().length > 0 && (state.stagedCount > 0 || stageAndCommit || amend);

  const toggleAmend = async (checked: boolean) => {
    amendControllerRef.current?.abort();
    amendControllerRef.current = null;
    setAmend(checked);
    if (checked && !commitMessage.trim()) {
      const controller = new AbortController();
      amendControllerRef.current = controller;
      try {
        const result = await calls.invoke(ReadLastCommitMessage, {}, { object: object.ref, signal: controller.signal });
        if (!controller.signal.aborted && result.message) {
          setCommitMessage(current => current.trim() ? current : result.message!);
        }
      } catch {
        // Leave the input editable if reading HEAD fails (for example on an unborn branch).
      } finally {
        if (amendControllerRef.current === controller) amendControllerRef.current = null;
      }
    }
  };

  const submitCommit = async () => {
    const trimmed = commitMessage.trim();
    if (!trimmed || !canSubmitCommit) return;
    amendControllerRef.current?.abort();
    amendControllerRef.current = null;
    setCommitting(true);
    onCommittingChange?.(true);
    try {
      const result = await calls.invoke(CommitDirectoryChanges, {
        message: trimmed,
        ...(amend ? { amend: true } : {}),
        ...(stageAndCommit ? { stageAll: true } : {}),
      }, { object: object.ref });
      setCommitMessage("");
      setAmend(false);
      toast.success(i18n.formatMessage(filesystemMessages.gitCommitted, result));
      void store.refresh();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitCommitFailed)));
    } finally {
      setCommitting(false);
      onCommittingChange?.(false);
    }
  };

  return <div className="flex shrink-0 flex-col gap-1.5 border-b px-2 py-2">
    <div className="flex items-start gap-1.5">
      <Textarea rows={1} value={commitMessage} disabled={committing}
        placeholder={i18n.text(filesystemMessages.gitCommitPlaceholder)}
        className="min-h-9 max-h-28 flex-1 resize-none text-xs"
        onChange={event => setCommitMessage(event.target.value)}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void submitCommit();
          }
        }} />
    </div>
    {state.git?.scoped && <p className="type-caption text-muted-foreground">{i18n.text(filesystemMessages.gitCommitRepoScopeHint)}</p>}
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <div className="flex items-center gap-1">
        <ToggleGroup type="single" variant="segmented" value={state.changeFilter}
          onValueChange={value => { if (value === "all" || value === "staged" || value === "unstaged") store.setChangeFilter(value); }}>
          <ToggleGroupItem value="all" className={filterItem}>{i18n.text(filesystemMessages.gitFilterAll)}</ToggleGroupItem>
          <ToggleGroupItem value="staged" className={filterItem}>{i18n.text(filesystemMessages.gitFilterStaged)}
            {state.stagedCount > 0 && <span className="tabular-nums text-muted-foreground">{state.stagedCount}</span>}
          </ToggleGroupItem>
          <ToggleGroupItem value="unstaged" className={filterItem}>{i18n.text(filesystemMessages.gitFilterUnstaged)}
            {state.unstagedCount > 0 && <span className="tabular-nums text-muted-foreground">{state.unstagedCount}</span>}
          </ToggleGroupItem>
        </ToggleGroup>
        <IconButton
          size="icon-xs"
          label={i18n.text(state.changeView === "list" ? filesystemMessages.changesViewTree : filesystemMessages.changesViewList)}
          onClick={() => store.setChangeView(state.changeView === "list" ? "tree" : "list")}>
          {state.changeView === "list" ? <ListTree /> : <List />}
        </IconButton>
      </div>
      <div className="flex items-center gap-1">
        <TooltipHint content={i18n.text(filesystemMessages.gitAmendTooltip)}>
          <label className="inline-flex cursor-pointer items-center gap-1 px-1 text-xs text-muted-foreground select-none hover:text-foreground">
            <Checkbox checked={amend} disabled={gitBusy} onCheckedChange={checked => { void toggleAmend(checked === true); }} />
            <span>{i18n.text(filesystemMessages.gitAmend)}</span>
          </label>
        </TooltipHint>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitStageAll)}
          disabled={gitBusy || state.unstagedCount === 0} onClick={onStageAll}>
          <Plus />
        </IconButton>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitUnstageAll)}
          disabled={gitBusy || state.stagedCount === 0} onClick={onUnstageAll}>
          <Minus />
        </IconButton>
        <StatefulButton type="button" size="xs" busy={committing} disabled={!canSubmitCommit && !committing}
          onClick={() => { void submitCommit(); }}>
          <Check data-icon="inline-start" />
          {i18n.text(stageAndCommit ? filesystemMessages.gitStageAndCommitAction : filesystemMessages.gitCommitAction)}
        </StatefulButton>
      </div>
    </div>
  </div>;
}
