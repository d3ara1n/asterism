import { terminalCard as appearance } from "../shared/card-appearance.ts";
import { useState, useEffect, type ReactNode } from "react";
import { TerminalSquare, Eye, Keyboard, Clock, BookOpen } from "lucide-react";
import { cardRenderer, creationEntry, toolRenderer, useI18n, useRendererCatalogs, type CreationInputProps, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { Input, Button, Field, FieldLabel, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, ToolHeader, ToolScrollArea, useToolResourceSubject, StreamingPreview, CreationForm, Spinner, cn } from "@asterism-app/sdk/ui";
import { commonMessages } from "../messages/common";
import { filesystemMessages } from "../messages/filesystem";
import { terminalMessages } from "../messages/terminal";
import { TerminalHeader, TerminalCard } from "./TerminalCard";
import { prepareTerminalImages } from "./image-renderer";
import { CreateTerminal, TerminalResource, TerminalView, TerminalInput, TerminalRead, TerminalWait, TerminalSee } from "./contract";
import { ShellProfilesCatalog, type TerminalStatus } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { useRendererObject, useRendererApplication } from "@asterism-app/sdk/renderer";
import { mediaMessages } from "../messages/media";
import { inputField, inputText, toolTextTail } from "../shared/tool-preview";
import shared from "../shared/shared.module.css";
import styles from "./terminal.module.css";

// Select's nonempty placeholder value is independent of actual profile IDs; all option values receive a prefix.
const DEFAULT_PROFILE = "default";
const profileValue = (id: string) => `profile:${id}`;

function TerminalCreation({ initialInput, busy, resolve, cancel }: CreationInputProps<{ title?: string; cwd?: string; profile?: string }>) {
  const i18n = useI18n(), catalogs = useRendererCatalogs(), settings = catalogs.get(ShellProfilesCatalog);
  const application = useRendererApplication();
  const [title, setTitle] = useState(initialInput?.title ?? ""), [cwd, setCwd] = useState(initialInput?.cwd ?? "");
  const [profile, setProfile] = useState<string | undefined>(initialInput?.profile), [browsing, setBrowsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <CreationForm busy={busy} disabled={browsing || !settings} onCancel={cancel} onSubmit={() => resolve({
    ...(title.trim() ? { title: title.trim() } : {}), ...(cwd.trim() ? { cwd: cwd.trim() } : {}), ...(profile !== undefined ? { profile } : {}),
  })}>
    <Field><FieldLabel htmlFor="terminal-title">{i18n.formatMessage(commonMessages.name)}</FieldLabel>
      <Input id="terminal-title" value={title} autoFocus maxLength={160} placeholder={i18n.formatMessage(terminalMessages.terminal)} onChange={event => setTitle(event.target.value)} /></Field>
    <Field><FieldLabel htmlFor="terminal-cwd">{i18n.formatMessage(terminalMessages.cwd)}</FieldLabel><div className={styles.cwdRow}>
      <Input id="terminal-cwd" value={cwd} spellCheck={false} placeholder={i18n.formatMessage(terminalMessages.cwdHint)} onChange={event => setCwd(event.target.value)} />
      <Button variant="secondary" type="button" disabled={browsing} onClick={() => {
        setBrowsing(true); setError(null);
        void application.pickDirectory(cwd).then(path => { if (path) setCwd(path); }).catch(failure => setError(String(failure))).finally(() => setBrowsing(false));
      }}>{i18n.formatMessage(filesystemMessages.browse)}</Button></div></Field>
    <Field><FieldLabel>{i18n.formatMessage(terminalMessages.profile)}</FieldLabel>
      <Select value={profile === undefined ? DEFAULT_PROFILE : profileValue(profile)} onValueChange={value => setProfile(value === DEFAULT_PROFILE ? undefined : value.slice("profile:".length))}><SelectTrigger className={styles.profileTrigger}><SelectValue /></SelectTrigger><SelectContent>
        <SelectItem value={DEFAULT_PROFILE}>{i18n.formatMessage(terminalMessages.defaultProfile)}</SelectItem>
        {settings?.profiles.map(item => <SelectItem key={item.id} value={profileValue(item.id)}>{item.id}</SelectItem>)}
      </SelectContent></Select></Field>
    {error && <p className={cn("type-caption", shared.destructive)}>{error}</p>}
    {catalogs.error && <p className={cn("type-caption", shared.destructive)}>{i18n.text(catalogs.error)}</p>}
  </CreationForm>;
}
function ReadBody({ result }: ToolRenderProps<z.infer<typeof TerminalRead.schema>>) {
  const data = result?.data;
  return data ? <ToolScrollArea><pre className={cn("type-code", styles.readOutput)}>{data.source === "raw" ? JSON.stringify(data.text) : data.text}</pre></ToolScrollArea> : null;
}
function ImageBody({ result }: ToolRenderProps<z.infer<typeof TerminalSee.schema>>) {
  const i18n = useI18n();
  const object = useRendererObject();
  const data = result?.data;
  const imageId = data?.image["$asterism.content"];
  const [url, setUrl] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!imageId) return;
    let active = true, blobUrl: string | undefined;
    setUrl(undefined); setFailed(false);
    void object.content.read({ "$asterism.content": imageId }).then(bytes => {
      if (!active) return;
      blobUrl = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: "image/png" }));
      setUrl(blobUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [imageId, object.content]);
  if (!data) return null;
  return <div className={shared.toolStack}>
    <div className={styles.imageFrame}>
      {url
        ? <img src={url} alt={`Terminal ${data.cols}×${data.rows}`} className={styles.terminalImage} onError={() => setFailed(true)} />
        : <div className={styles.imagePlaceholder}>
            {failed
              ? <p className={cn("type-caption", shared.destructive)}>{i18n.text(mediaMessages.unavailable)}</p>
              : <Spinner className={shared.muted} />}
          </div>}
    </div>
    <div className={cn("type-caption", styles.statusRow)}>
      <span className={shared.mono}>{data.cols} × {data.rows}</span>
      <span>{i18n.formatMessage(terminalMessages.state, { state: data.state })}</span>
    </div>
  </div>;
}
/** Terminal status row: state · cwd (with integration) · latest exit code (with integration) · error message */
function StatusRow({ data, children }: { data: TerminalStatus; children?: ReactNode }) {
  const i18n = useI18n();
  return <div className={cn("type-caption", styles.statusRow)}>
    <span>{i18n.formatMessage(terminalMessages.state, { state: data.state })}</span>
    {data.integration && data.cwd && <span className={styles.statusPath}>{data.cwd}</span>}
    {data.integration && data.lastExitCode !== null && <span>{i18n.formatMessage(terminalMessages.lastExit, { code: data.lastExitCode })}</span>}
    {data.error && <span className={styles.statusError}>{data.error}</span>}
    {children}
  </div>;
}
/** Input preview: text → [key] → ↵, concatenated in send order */
function sentDisplay(args: ToolRenderProps["args"]): string | undefined {
  const text = inputText(args, "text"), key = inputText(args, "key"), enter = inputField(args, "enter") === true;
  if (text === undefined && key === undefined && !enter) return undefined;
  let display = text ?? "";
  if (key !== undefined) display += (display ? " " : "") + `[${key}]`;
  if (enter) display += "\u21b5";
  return display || undefined;
}
function InputBody({ args, result, phase }: ToolRenderProps<z.infer<typeof TerminalInput.schema>>) {
  const data = result?.data, display = sentDisplay(args);
  if (phase === "input") return display !== undefined ? <StreamingPreview>
    <pre className={cn("type-code", styles.inputPreview)}>{toolTextTail(display)}</pre>
  </StreamingPreview> : null;
  if (display === undefined && !data) return null;
  return <div className={shared.toolStackSpacious}>
    {display !== undefined && <ToolScrollArea className={styles.inputScroll}><pre className={cn("type-code", styles.inputPreview)}>{display}</pre></ToolScrollArea>}
    {data && <StatusRow data={data} />}
  </div>;
}
function WaitBody({ result }: ToolRenderProps<z.infer<typeof TerminalWait.schema>>) {
  const i18n = useI18n(), data = result?.data;
  if (!data) return null;
  return <StatusRow data={data}>
    <span>{i18n.formatMessage(terminalMessages.elapsed, { seconds: (data.elapsedMs / 1000).toFixed(1) })}</span>
  </StatusRow>;
}
const header = (label: typeof terminalMessages.input) => function Header({ invocation }: ToolRenderProps) {
  const i18n = useI18n(); return <ToolHeader label={i18n.formatMessage(label)} subject={useToolResourceSubject(invocation.resource)} />;
};
const inputBody = { headerRenderer: header(terminalMessages.input), bodyRenderer: InputBody };
const waitHeader = { headerRenderer: header(terminalMessages.wait) };
const waitResult = { headerRenderer: header(terminalMessages.wait), bodyRenderer: WaitBody };
const readView = { headerRenderer: header(terminalMessages.read), bodyRenderer: ReadBody };
const imageView = { headerRenderer: header(terminalMessages.see), bodyRenderer: ImageBody };
export default {
  prepare: prepareTerminalImages,
  resources: [{ kind: TerminalResource.kind, label: terminalMessages.terminal, icon: <TerminalSquare size={16} />, card: appearance }],
  cards: [cardRenderer(TerminalView, { ...appearance, Body: TerminalCard, Header: TerminalHeader })],
  creations: [creationEntry(CreateTerminal, { id: "asterism.builtin/terminal.local", label: terminalMessages.terminal, icon: <TerminalSquare size={16} />, group: "resources", InputView: TerminalCreation, triggers: { menu: {} } })],
  tools: [
    toolRenderer(TerminalInput, { label: terminalMessages.input, icon: <Keyboard size={14} />, input: { ...inputBody, streaming: ({ args }) => !!sentDisplay(args) }, execution: inputBody, result: inputBody }),
    toolRenderer(TerminalWait, { label: terminalMessages.wait, icon: <Clock size={14} />, input: waitHeader, execution: waitHeader, result: waitResult }),
    toolRenderer(TerminalRead, { label: terminalMessages.read, icon: <BookOpen size={14} />, input: { headerRenderer: readView.headerRenderer }, execution: readView, result: readView }),
    toolRenderer(TerminalSee, { label: terminalMessages.see, icon: <Eye size={14} />, input: { headerRenderer: imageView.headerRenderer }, execution: { headerRenderer: imageView.headerRenderer }, result: imageView }),
  ],
} satisfies RendererModule;
