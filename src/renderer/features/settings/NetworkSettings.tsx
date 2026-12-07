import { useEffect, useId, useState } from "react";
import { Copy, ExternalLink, Globe, Radio } from "lucide-react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { RadioGroup, RadioGroupItem } from "@asterism-app/ui/ui/radio-group";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatusBadge, StatusIcon, type StatusTone } from "@asterism-app/ui/ui/status";
import { Switch } from "@asterism-app/ui/ui/switch";
import {
  Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet, FieldTitle,
} from "@asterism-app/ui/ui/field";
import { useSettingsAction } from "@asterism-app/ui/use-settings-action";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { cn } from "@asterism-app/ui/utils";
import { networkPreferenceSchema, proxyAddress, type NetworkPreference, type NetworkState } from "../../../shared/network";
import { normalizeBindHost, webServerPreferenceSchema, type WebServerState, type WebServerStatus } from "../../../shared/web-server";
import { networkMessages as messages } from "../../messages/network";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { useIsland, useIslandCancel } from "../../shared/weave/Screen";
import { Fold, FoldPresence } from "../../shared/fold";
import { panelIslandWidth } from "../../shared/weave/IslandPanel";
import { Editor, ReadStatus } from "../configuration/forms";
import { Section } from "@asterism-app/ui/settings-layout";
import { host, hostCapabilities } from "../../host";

type Mode = NetworkPreference["mode"];
const modes: readonly Mode[] = ["system", "direct", "custom"];
const proxyIslandId = "network-proxy";
const webServerIslandId = "network-web-server";

export const webServerStatusTone: Record<WebServerStatus, StatusTone> = {
  running: "success",
  starting: "progress",
  error: "error",
  stopped: "neutral",
};

export const webServerStatusLabel = {
  running: messages.webServerRunning,
  starting: messages.webServerStarting,
  error: messages.webServerError,
  stopped: messages.webServerStopped,
} as const;

/** The settings list shows saved proxy and optional web server states; editing happens in islands and saves explicitly. */
export function NetworkSettings() {
  if (!hostCapabilities.network && !hostCapabilities.webServer) return null;
  return <NetworkSettingsContent />;
}

function NetworkSettingsContent() {
  const i18n = useI18n(), island = useIsland();
  const [state, setState] = useState<NetworkState | null>(null);
  const [webState, setWebState] = useState<WebServerState | null>(null);
  const [readError, setReadError] = useState<UiText | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    let active = true;
    const acceptNetwork = (value: NetworkState) => { if (active) { setState(value); setReadError(null); } };
    const acceptWeb = (value: WebServerState) => { if (active) setWebState(value); };
    const stopNetwork = host.network.onChanged(acceptNetwork);
    const stopWeb = host.webServer.onChanged(acceptWeb);
    void host.network.get().then(acceptNetwork).catch(error => { if (active) setReadError(failureDisplay(error, messages.loadFailed)); });
    void host.webServer.get().then(acceptWeb).catch(error => { if (active) setReadError(current => current ?? failureDisplay(error, messages.webServerLoadFailed)); });
    return () => { active = false; stopNetwork(); stopWeb(); };
  }, [attempt]);

  const preference = state?.preference;
  const modeLabel = preference && i18n.text(messages[preference.mode]);
  const restart = () => {
    setRestarting(true);
    // The quit confirmation may cancel the restart; the button becomes available again.
    void host.startup.restart().finally(() => setRestarting(false));
  };

  const webTone = webState ? webServerStatusTone[webState.status] : "neutral";

  return <Section title={i18n.text(messages.title)} hint={i18n.text(messages.summary)}>
    <ReadStatus loaded={!!state && !!webState} error={readError} onRetry={() => { setReadError(null); setAttempt(value => value + 1); }} />
    {state && preference && webState && <ItemGroup className="surface-group">
      <ListRow title={i18n.text(messages.proxy)}
        description={preference.mode === "custom" ? `${modeLabel} · ${preference.server}` : modeLabel}
        details={state.restartRequired ? i18n.text(messages.restartRequired) : undefined}
        selected={island.has(proxyIslandId)}
        onOpen={origin => void island.open({ key: proxyIslandId, label: messages.proxy, width: panelIslandWidth, origin,
          render: () => <ProxyEditor saved={preference} /> })}
        actions={state.restartRequired && <Button size="sm" variant="outline" disabled={restarting} aria-busy={restarting} onClick={restart}>
          {restarting && <Spinner data-icon="inline-start" />}{i18n.text(messages.restartNow)}
        </Button>} />
      <ItemSeparator />
      <ListRow title={i18n.text(messages.webServer)}
        media={<StatusIcon tone={webTone}
          icon={webState.status === "running" ? Radio : webState.status === "stopped" ? Globe : undefined}
          className="size-4 shrink-0" />}
        description={webState.status === "running" && webState.urls[0]
          ? <span className="font-mono text-xs" translate="no">{webState.urls[0]}</span>
          : <span className="font-mono text-xs" translate="no">{webState.preference.host}:{webState.preference.port}</span>}
        details={webState.status === "error" ? (webState.error ?? undefined) : undefined}
        selected={island.has(webServerIslandId)}
        actions={<StatusBadge tone={webTone}>{i18n.text(webServerStatusLabel[webState.status])}</StatusBadge>}
        onOpen={origin => void island.open({ key: webServerIslandId, label: messages.webServer, width: panelIslandWidth, origin,
          render: () => <WebServerEditor initial={webState} /> })} />
    </ItemGroup>}
  </Section>;
}

/** Edits a working copy of the saved preference; Save validates the whole preference and closes on success. */
function ProxyEditor({ saved }: { saved: NetworkPreference }) {
  const i18n = useI18n(), island = useIsland(), id = useId();
  useIslandCancel(async () => { await island.close(); });
  const [draft, setDraft] = useState(saved);
  const [serverInvalid, setServerInvalid] = useState(false);
  const { run, busy, error } = useSettingsAction(messages.saveFailed);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const form = `${id}-form`;

  const save = async () => {
    // Outside custom mode the address is retained only when usable, so an unfinished edit does not block saving the mode.
    const next = draft.mode === "custom" ? draft : { ...draft, server: proxyAddress(draft.server) ?? saved.server };
    const parsed = networkPreferenceSchema.safeParse(next);
    if (!parsed.success) { setServerInvalid(true); return; }
    if (await run(() => host.network.set(parsed.data))) void island.close({ force: true });
  };

  return <Editor title={i18n.text(messages.proxy)} form={form} dirty={dirty} busy={busy} error={error}>
    <form id={form} className="space-y-6" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy} className="flex flex-col gap-6">
        <FieldSet>
          <FieldLegend variant="label">{i18n.text(messages.mode)}</FieldLegend>
          <RadioGroup className="gap-2" value={draft.mode} onValueChange={value => {
            const mode = modes.find(mode => mode === value);
            if (mode) { setDraft({ ...draft, mode }); setServerInvalid(false); }
          }}>
            {modes.map(mode => <FieldLabel key={mode} htmlFor={`${id}-${mode}`}>
              <Field orientation="horizontal">
                <RadioGroupItem id={`${id}-${mode}`} value={mode} aria-describedby={`${id}-${mode}-hint`} />
                <FieldContent>
                  <FieldTitle>{i18n.text(messages[mode])}</FieldTitle>
                  <FieldDescription id={`${id}-${mode}-hint`}>{i18n.text(messages[`${mode}Hint`])}</FieldDescription>
                </FieldContent>
              </Field>
            </FieldLabel>)}
          </RadioGroup>
        </FieldSet>
        <FoldPresence>{draft.mode === "custom" && <Fold key="custom"><FieldGroup>
          <Field data-invalid={serverInvalid}>
            <FieldLabel htmlFor={`${id}-server`}>{i18n.text(messages.server)}</FieldLabel>
            <Input id={`${id}-server`} value={draft.server} aria-invalid={serverInvalid}
              aria-describedby={`${id}-server-hint${serverInvalid ? ` ${id}-server-error` : ""}`}
              placeholder="http://127.0.0.1:7890" autoComplete="off" spellCheck={false} autoFocus={!draft.server}
              onChange={event => {
                const server = event.target.value;
                setDraft({ ...draft, server });
                if (serverInvalid && proxyAddress(server)) setServerInvalid(false);
              }} />
            <FieldDescription id={`${id}-server-hint`}>{i18n.text(messages.serverHint)}</FieldDescription>
            {serverInvalid && <FieldError id={`${id}-server-error`}>{i18n.text(messages.invalidServer)}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-bypass`}>{i18n.text(messages.bypass)}</FieldLabel>
            <Input id={`${id}-bypass`} value={draft.bypass} aria-describedby={`${id}-bypass-hint`}
              placeholder="*.local,192.168.0.0/16" autoComplete="off" spellCheck={false}
              onChange={event => setDraft({ ...draft, bypass: event.target.value })} />
            <FieldDescription id={`${id}-bypass-hint`}>{i18n.text(messages.bypassHint)}</FieldDescription>
          </Field>
        </FieldGroup></Fold>}</FoldPresence>
      </fieldset>
      <p className="type-caption">{i18n.text(messages.externalHint)}</p>
    </form>
  </Editor>;
}

/** Edits optional Web Server settings; saving starts or stops the local HTTP/WS listener immediately. */
function WebServerEditor({ initial }: { initial: WebServerState }) {
  const i18n = useI18n(), island = useIsland(), id = useId();
  useIslandCancel(async () => { await island.close(); });
  const [live, setLive] = useState(initial);
  const [enabled, setEnabled] = useState(initial.preference.enabled);
  const [hostInput, setHostInput] = useState(initial.preference.host);
  const [portInput, setPortInput] = useState(String(initial.preference.port));
  const [hostInvalid, setHostInvalid] = useState(false);
  const [portInvalid, setPortInvalid] = useState(false);
  const { run, busy, error } = useSettingsAction(messages.webServerSaveFailed);
  const form = `${id}-form`;

  useEffect(() => host.webServer.onChanged(setLive), []);

  const parsedPort = Number(portInput.trim());
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
  const dirty = enabled !== live.preference.enabled
    || hostInput.trim() !== live.preference.host
    || portInput.trim() !== String(live.preference.port);

  const save = async () => {
    const normalizedHost = normalizeBindHost(hostInput);
    const badHost = !normalizedHost;
    const badPort = !validPort;
    setHostInvalid(badHost);
    setPortInvalid(badPort);
    if (badHost || badPort) return;
    const parsed = webServerPreferenceSchema.safeParse({ enabled, host: normalizedHost, port: parsedPort });
    if (!parsed.success) return;
    const result = await run(() => host.webServer.set(parsed.data));
    if (result) {
      const next = result.value;
      setLive(next);
      setEnabled(next.preference.enabled);
      setHostInput(next.preference.host);
      setPortInput(String(next.preference.port));
      if (next.status !== "error" && !next.preference.enabled) void island.close({ force: true });
    }
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(i18n.text(messages.webServerUrlCopied));
    } catch {
      toast.error(i18n.text(messages.webServerUrlCopyFailed));
    }
  };

  const tone = webServerStatusTone[live.status];

  return <Editor title={i18n.text(messages.webServer)} form={form} dirty={dirty} busy={busy} error={error}>
    <form id={form} className="space-y-6" onSubmit={event => { event.preventDefault(); void save(); }}>
      <section className={cn(
        "rounded-lg border px-4 py-3.5 space-y-3",
        live.status === "running" && "border-success/35 bg-success/5",
        live.status === "error" && "border-destructive/40 bg-destructive/5",
        live.status !== "running" && live.status !== "error" && "border-border bg-muted/50",
      )}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <StatusIcon tone={tone} icon={live.status === "running" ? Radio : live.status === "stopped" ? Globe : undefined} className="size-4 shrink-0" />
            <span className="type-label">{i18n.text(messages.webServer)}</span>
          </div>
          <StatusBadge tone={tone}>{i18n.text(webServerStatusLabel[live.status])}</StatusBadge>
        </div>
        {live.status === "error" && live.error && (
          <p className="type-caption text-destructive select-text wrap-anywhere">{live.error}</p>
        )}
        {live.status === "running" && live.urls.length > 0 && <div className="space-y-1.5">
          <p className="type-caption">{i18n.text(messages.webServerUrls)}</p>
          <ul className="space-y-1.5">
            {live.urls.map(url => <li key={url} className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2.5 py-1.5">
              <code className="type-code min-w-0 truncate text-xs select-all">{url}</code>
              <div className="flex shrink-0 items-center gap-1">
                <IconButton size="icon-xs" label={i18n.text(messages.webServerOpenUrl)} asChild>
                  <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
                </IconButton>
                <IconButton size="icon-xs" label={i18n.text(messages.webServerCopyUrl)} onClick={() => { void copyUrl(url); }}>
                  <Copy />
                </IconButton>
              </div>
            </li>)}
          </ul>
        </div>}
      </section>

      <fieldset disabled={busy} className="flex flex-col gap-6">
        <Field orientation="horizontal" className="items-start justify-between gap-4">
          <FieldContent>
            <FieldLabel htmlFor={`${id}-enabled`}>{i18n.text(messages.webServerEnable)}</FieldLabel>
            <FieldDescription id={`${id}-enabled-hint`}>{i18n.text(messages.webServerEnableHint)}</FieldDescription>
          </FieldContent>
          <Switch id={`${id}-enabled`} aria-describedby={`${id}-enabled-hint`} checked={enabled} onCheckedChange={setEnabled} />
        </Field>
        <FieldGroup>
          <Field data-invalid={hostInvalid}>
            <FieldLabel htmlFor={`${id}-host`}>{i18n.text(messages.webServerHost)}</FieldLabel>
            <Input id={`${id}-host`} value={hostInput} aria-invalid={hostInvalid}
              aria-describedby={`${id}-host-hint${hostInvalid ? ` ${id}-host-error` : ""}`}
              placeholder="127.0.0.1" autoComplete="off" spellCheck={false}
              onChange={event => {
                const value = event.target.value;
                setHostInput(value);
                if (hostInvalid && normalizeBindHost(value)) setHostInvalid(false);
              }} />
            <FieldDescription id={`${id}-host-hint`}>{i18n.text(messages.webServerHostHint)}</FieldDescription>
            {hostInvalid && <FieldError id={`${id}-host-error`}>{i18n.text(messages.webServerInvalidHost)}</FieldError>}
          </Field>
          <Field data-invalid={portInvalid}>
            <FieldLabel htmlFor={`${id}-port`}>{i18n.text(messages.webServerPort)}</FieldLabel>
            <Input id={`${id}-port`} type="number" min={1} max={65535} value={portInput} aria-invalid={portInvalid}
              aria-describedby={`${id}-port-hint${portInvalid ? ` ${id}-port-error` : ""}`}
              placeholder="3920" autoComplete="off"
              onChange={event => {
                const value = event.target.value;
                setPortInput(value);
                const nextPort = Number(value.trim());
                if (portInvalid && Number.isInteger(nextPort) && nextPort >= 1 && nextPort <= 65535) setPortInvalid(false);
              }} />
            <FieldDescription id={`${id}-port-hint`}>{i18n.text(messages.webServerPortHint)}</FieldDescription>
            {portInvalid && <FieldError id={`${id}-port-error`}>{i18n.text(messages.webServerInvalidPort)}</FieldError>}
          </Field>
        </FieldGroup>
      </fieldset>
      <p className="type-caption">{i18n.text(messages.webServerSecurityHint)}</p>
    </form>
  </Editor>;
}
