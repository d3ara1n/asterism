import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererApplication } from "@asterism-app/sdk/renderer";
import {
  Alert, AlertDescription, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, Input, StatefulButton, ToggleGroup, ToggleGroupItem, cn, commonMessages, useSettingsAction,
} from "@asterism-app/sdk/ui";
import { agentsMessages as messages } from "../messages/agents";
import { settingsMessages } from "../settings/contract";
import shared from "../shared/shared.module.css";
import { agentFileSchema, exportAgents, reviewImport, type ImportChoice, type PortableAgent } from "./agent-transfer";
import { useConfigurationAction } from "./renderer-state";
import styles from "./configuration.module.css";

type ImportFile = { filename: string; agents: PortableAgent[] };

export function AgentTransferActions({ agents }: { agents: AgentConfiguration[] }) {
  const i18n = useI18n(), input = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<ImportFile | "export" | null>(null);
  const read = useSettingsAction(messages.readFailed, message => toast.error(i18n.text(message)));
  const openFile = async (file: File) => {
    const result = await read.run(() => file.text());
    if (!result) return;
    let data: unknown;
    try { data = JSON.parse(result.value); }
    catch { toast.error(i18n.text(messages.invalidJson)); return; }
    const parsed = agentFileSchema.safeParse(data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      const path = [...issue.path, ...(issue.code === "unrecognized_keys" ? issue.keys.slice(0, 1) : [])].join(".");
      toast.error(i18n.formatMessage(messages.invalidFile, { field: path || file.name }));
      return;
    }
    setDialog({ filename: file.name, agents: parsed.data.agents });
  };
  return <>
    <input ref={input} type="file" hidden accept=".json,application/json" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void openFile(file);
    }} />
    <StatefulButton size="sm" variant="outline" disabled={!agents.length} busy={read.busy} onClick={() => input.current?.click()}>
      <Upload />{i18n.text(messages.importAgents)}
    </StatefulButton>
    <Button size="sm" variant="outline" disabled={!agents.length || read.busy} onClick={() => setDialog("export")}>
      <Download />{i18n.text(messages.exportAgents)}
    </Button>
    {dialog && <TransferDialog agents={agents} file={dialog === "export" ? null : dialog} onClose={() => setDialog(null)} />}
  </>;
}

async function* jsonBytes(agents: AgentConfiguration[]) {
  yield new TextEncoder().encode(exportAgents(agents));
}

type Row = ImportChoice & { selected: boolean };

function TransferDialog({ agents, file, onClose }: {
  agents: AgentConfiguration[]; file: ImportFile | null; onClose(): void;
}) {
  const i18n = useI18n(), application = useRendererApplication();
  const save = useConfigurationAction("inline"), download = useSettingsAction(messages.exportFailed);
  const { busy, error } = file ? save : download;
  const [rows, setRows] = useState<Row[]>(() => (file?.agents ?? agents).map(agent => ({
    agent, selected: !!file, replace: false, newId: "",
  })));
  const patch = (index: number, changes: Partial<Omit<Row, "agent">>) =>
    setRows(previous => previous.map((row, at) => at === index ? { ...row, ...changes } : row));
  const selected = rows.filter(row => row.selected);
  const count = selected.length;
  const existing = new Set(agents.map(agent => agent.id));
  const review = file ? reviewImport(selected, existing) : null;
  const replace = review?.entries.filter(entry => entry.replace).length ?? 0;
  const filename = file?.filename ?? (count === 1 ? `${selected[0]!.agent.id}.json` : "agents.json");
  const submit = async () => {
    if (review) {
      if (await save.run({ type: "agent.import", entries: review.entries })) onClose();
    } else {
      const ids = new Set(selected.map(row => row.agent.id));
      const result = await download.run(() => application.files.save(filename, jsonBytes(agents.filter(agent => ids.has(agent.id)))));
      if (result?.value) onClose();
    }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className={styles.transferDialog}>
      <DialogHeader>
        <DialogTitle>{i18n.text(file ? messages.importTitle : messages.exportTitle)}</DialogTitle>
        <DialogDescription className={shared.truncate}>{filename}</DialogDescription>
      </DialogHeader>
      <div className={shared.between}>
        <label className={shared.row}>
          <Checkbox disabled={busy} checked={count === rows.length || (count > 0 && "indeterminate")}
            onCheckedChange={value => setRows(previous => previous.map(row => ({ ...row, selected: value === true })))} />
          {i18n.text(messages.selectAll)}
        </label>
        <span className="type-caption">{i18n.formatMessage(messages.selectedCount, { count, total: rows.length })}</span>
      </div>
      <div className={cn("surface-group", styles.transferList)}>
        {rows.map(({ agent, selected, replace, newId }, index) => {
          const conflict = file && existing.has(agent.id);
          const problem = review?.errors.get(agent.id);
          return <div key={agent.id} className={styles.transferRow}>
            <div className={shared.row}>
              <label className={cn(shared.row, shared.grow)}>
                <Checkbox checked={selected} disabled={busy} aria-label={agent.id}
                  onCheckedChange={value => patch(index, { selected: value === true })} />
                <div className={shared.grow}>
                  <div className={shared.rowSm}>
                    <span className={cn(shared.mono, shared.truncate)} title={agent.id}>{agent.id}</span>
                    {conflict && <span className={cn("type-caption", shared.warning, styles.conflict)}>{i18n.text(messages.idExists)}</span>}
                  </div>
                  <div className={cn("type-caption", shared.truncate)}>{agent.description}</div>
                </div>
              </label>
              {conflict ? <ToggleGroup type="single" variant="segmented" size="sm" aria-label={agent.id}
                value={replace ? "replace" : "new"} disabled={busy || !selected}
                onValueChange={value => { if (value) patch(index, { replace: value === "replace" }); }}>
                <ToggleGroupItem value="replace">{i18n.text(messages.replace)}</ToggleGroupItem>
                <ToggleGroupItem value="new">{i18n.text(messages.createNew)}</ToggleGroupItem>
              </ToggleGroup> : file && <span className="type-caption">{i18n.text(messages.createNew)}</span>}
            </div>
            {conflict && selected && !replace && <div className={styles.newId}>
              <Input className={shared.mono} required maxLength={160} value={newId} disabled={busy}
                aria-label={i18n.formatMessage(messages.renameId, { name: agent.id })} placeholder={i18n.text(messages.newId)}
                aria-invalid={!!problem && problem !== "required"} onChange={event => patch(index, { newId: event.target.value })} />
              {problem && problem !== "required" && <p className={cn("type-caption", shared.destructive)}>
                {i18n.text(problem === "taken" ? settingsMessages.idTaken : messages.invalidId)}
              </p>}
            </div>}
          </div>;
        })}
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>}
      <DialogFooter>
        {review && <span className={cn("type-caption", styles.transferSummary)}>{review.errors.size
          ? i18n.formatMessage(messages.renameCount, { count: review.errors.size })
          : i18n.formatMessage(messages.importSummary, { created: count - replace, replaced: replace })}</span>}
        <Button variant="outline" disabled={busy} onClick={onClose}>{i18n.text(commonMessages.cancel)}</Button>
        <StatefulButton busy={busy} disabled={!count || !!review?.errors.size} onClick={() => void submit()}>
          {i18n.formatMessage(file ? messages.importCount : messages.exportCount, { count })}
        </StatefulButton>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
