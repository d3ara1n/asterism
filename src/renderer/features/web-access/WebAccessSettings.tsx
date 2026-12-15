import { useEffect, useId, useState } from "react";
import { Radio, RotateCcw } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import {
  Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet, FieldTitle,
} from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Item, ItemActions, ItemContent, ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { OptimisticSwitch } from "@asterism-app/ui/ui/optimistic-switch";
import { RadioGroup, RadioGroupItem } from "@asterism-app/ui/ui/radio-group";
import { StatusText } from "@asterism-app/ui/ui/status";
import { Row, Section } from "@asterism-app/ui/settings-layout";
import {
  bindHostScope, defaultWebServerPreference, isLoopbackHost, normalizeBindHost, webServerPreferenceSchema,
  type WebAccessBindScope, type WebServerPreference,
} from "@asterism-app/runtime/shared/web-server";
import { webAccessMessages as messages } from "../../messages/web-access";
import { useI18n } from "../../shared/i18n";
import { Fold, FoldPresence } from "../../shared/fold";
import { ReadStatus } from "../configuration/forms";
import { useWebAccess } from "./state";
import { WebAccessEndpointList, WebAccessNetworkWarning, webAccessStatusLabel, webAccessStatusTone } from "./controls";
import { WebAccessAuthSection } from "./WebAccessAuthSection";

const scopes: readonly { id: WebAccessBindScope; title: typeof messages.scopeLocalTitle; hint: typeof messages.scopeLocalHint }[] = [
  { id: "local", title: messages.scopeLocalTitle, hint: messages.scopeLocalHint },
  { id: "network", title: messages.scopeLanTitle, hint: messages.scopeLanHint },
  { id: "custom", title: messages.scopeCustomTitle, hint: messages.scopeCustomHint },
];

function resolvedHost(scope: WebAccessBindScope, customHost: string): string {
  if (scope === "local") return "127.0.0.1";
  if (scope === "network") return "0.0.0.0";
  return customHost;
}

/** Dedicated Web access settings: immediate enable switch, live endpoints and connections, plus connection binding settings. */
export function WebAccessSettings() {
  const i18n = useI18n();
  const id = useId();
  const {
    state, loadError, actionError, busy, saving, disconnecting,
    retryLoad, set, toggle, retryStart, disconnectClients,
  } = useWebAccess();

  const [scope, setScope] = useState<WebAccessBindScope>("local");
  const [customHost, setCustomHost] = useState("");
  const [portInput, setPortInput] = useState(String(defaultWebServerPreference.port));
  const [hostInvalid, setHostInvalid] = useState(false);
  const [portInvalid, setPortInvalid] = useState(false);
  const [syncedPreference, setSyncedPreference] = useState<{ host: string; port: number } | null>(null);

  const savedHost = state?.preference.host;
  const savedPort = state?.preference.port;
  useEffect(() => {
    if (savedHost === undefined || savedPort === undefined) return;
    if (syncedPreference && syncedPreference.host === savedHost && syncedPreference.port === savedPort) return;
    const nextScope = bindHostScope(savedHost);
    setScope(nextScope);
    if (nextScope === "custom") setCustomHost(savedHost);
    setPortInput(String(savedPort));
    setHostInvalid(false);
    setPortInvalid(false);
    setSyncedPreference({ host: savedHost, port: savedPort });
  }, [savedHost, savedPort, syncedPreference]);

  const draftHost = resolvedHost(scope, customHost);
  const normalizedDraftHost = normalizeBindHost(draftHost);
  const parsedPort = Number(portInput.trim());
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
  const connectionDirty = !!state && (
    draftHost.trim() !== state.preference.host
    || portInput.trim() !== String(state.preference.port)
  );
  const formId = `${id}-connection`;

  const resetConnection = () => {
    if (!state) return;
    const nextScope = bindHostScope(state.preference.host);
    setScope(nextScope);
    if (nextScope === "custom") setCustomHost(state.preference.host);
    setPortInput(String(state.preference.port));
    setHostInvalid(false);
    setPortInvalid(false);
  };

  const applyConnection = async () => {
    if (!state) return;
    const badHost = !normalizedDraftHost;
    const badPort = !validPort;
    setHostInvalid(badHost);
    setPortInvalid(badPort);
    if (badHost || badPort) return;
    const parsed = webServerPreferenceSchema.safeParse({
      enabled: state.preference.enabled,
      host: normalizedDraftHost,
      port: parsedPort,
    });
    if (!parsed.success) return;
    const next: WebServerPreference = parsed.data;
    const result = await set(next);
    if (result) {
      setSyncedPreference({ host: result.preference.host, port: result.preference.port });
      const nextScope = bindHostScope(result.preference.host);
      setScope(nextScope);
      if (nextScope === "custom") setCustomHost(result.preference.host);
      setPortInput(String(result.preference.port));
    }
  };

  const tone = state ? webAccessStatusTone[state.status] : "neutral";
  const statusLabel = state ? i18n.text(webAccessStatusLabel[state.status]) : "";

  return <>
    <ReadStatus loaded={!!state} error={loadError} onRetry={retryLoad} />
    {state && <>
      <div className="mt-2">
        <ItemGroup className="surface-group">
          <Row label={i18n.text(messages.enable)} hint={i18n.text(messages.enableHint)}>
            <OptimisticSwitch checked={state.preference.enabled} aria-label={i18n.text(messages.enable)}
              onCommit={value => toggle(value)} />
          </Row>
          <FoldPresence>{state.status !== "stopped" && <Fold key="runtime">
            <ItemSeparator />
            <Item>
              <ItemContent className="min-w-0 gap-1">
                <StatusText tone={tone} icon={state.status === "running" ? Radio : undefined}>
                  {state.status === "running"
                    ? `${statusLabel} · ${i18n.formatMessage(messages.connections, { count: state.clientCount })}`
                    : statusLabel}
                </StatusText>
                {state.status === "error" && state.error && (
                  <p className="type-caption text-destructive select-text wrap-anywhere">{state.error}</p>
                )}
              </ItemContent>
              <ItemActions>
                {state.status === "running" && state.clientCount > 0 && (
                  <StatefulButton size="sm" variant="outline" busy={disconnecting} disabled={saving}
                    onClick={() => { void disconnectClients(); }}>
                    {i18n.text(messages.disconnectAll)}
                  </StatefulButton>
                )}
                {state.status === "error" && (
                  <StatefulButton size="sm" variant="outline" busy={saving} disabled={disconnecting} onClick={() => { void retryStart(); }}>
                    {i18n.text(messages.retry)}
                  </StatefulButton>
                )}
              </ItemActions>
            </Item>
          </Fold>}</FoldPresence>
        </ItemGroup>
        {actionError && <p role="alert" className="type-caption mt-2 px-1 text-destructive">{i18n.text(actionError)}</p>}
      </div>

      <FoldPresence>{state.status === "running" && state.endpoints.length > 0 && <Fold key="addresses">
        <Section title={i18n.text(messages.addressesTitle)}>
          <WebAccessEndpointList endpoints={state.endpoints} />
          <WebAccessNetworkWarning host={state.preference.host} passwordSet={state.auth.passwordSet} className="mt-2 px-1" />
        </Section>
      </Fold>}</FoldPresence>

      <WebAccessAuthSection />

      <Section title={i18n.text(messages.connectionTitle)} action={connectionDirty && (
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={resetConnection}>
            {i18n.text(messages.reset)}
          </Button>
          <StatefulButton type="submit" form={formId} size="sm" busy={saving} disabled={disconnecting}>
            {i18n.text(messages.apply)}
          </StatefulButton>
        </div>
      )}>
        <form id={formId} onSubmit={event => { event.preventDefault(); void applyConnection(); }}>
          <fieldset disabled={busy} className="flex flex-col gap-5">
            <FieldSet>
              <FieldLegend variant="label">{i18n.text(messages.scopeLabel)}</FieldLegend>
              <RadioGroup className="gap-2" value={scope} onValueChange={value => {
                const next = scopes.find(item => item.id === value)?.id;
                if (!next) return;
                setScope(next);
                setHostInvalid(false);
              }}>
                {scopes.map(option => <FieldLabel key={option.id} htmlFor={`${id}-scope-${option.id}`}>
                  <Field orientation="horizontal">
                    <RadioGroupItem id={`${id}-scope-${option.id}`} value={option.id} aria-describedby={`${id}-scope-${option.id}-hint`} />
                    <FieldContent>
                      <FieldTitle>{i18n.text(option.title)}</FieldTitle>
                      <FieldDescription id={`${id}-scope-${option.id}-hint`}>{i18n.text(option.hint)}</FieldDescription>
                    </FieldContent>
                  </Field>
                </FieldLabel>)}
              </RadioGroup>
            </FieldSet>

            <FoldPresence>{scope === "custom" && <Fold key="custom-host">
              <Field data-invalid={hostInvalid}>
                <FieldLabel htmlFor={`${id}-host`}>{i18n.text(messages.customAddress)}</FieldLabel>
                <Input id={`${id}-host`} value={customHost} aria-invalid={hostInvalid}
                  aria-describedby={hostInvalid ? `${id}-host-error` : undefined}
                  placeholder="100.64.0.1" autoComplete="off" spellCheck={false} autoFocus={!customHost}
                  onChange={event => {
                    const value = event.target.value;
                    setCustomHost(value);
                    if (hostInvalid && normalizeBindHost(value)) setHostInvalid(false);
                  }} />
                {hostInvalid && <FieldError id={`${id}-host-error`}>{i18n.text(messages.invalidHost)}</FieldError>}
              </Field>
            </Fold>}</FoldPresence>

            <Field data-invalid={portInvalid}>
              <FieldLabel htmlFor={`${id}-port`}>{i18n.text(messages.port)}</FieldLabel>
              <div className="flex items-center gap-2">
                <Input id={`${id}-port`} type="number" min={1} max={65535} value={portInput} aria-invalid={portInvalid}
                  aria-describedby={portInvalid ? `${id}-port-error` : undefined}
                  placeholder={String(defaultWebServerPreference.port)} autoComplete="off"
                  className="w-36 tabular-nums"
                  onChange={event => {
                    const value = event.target.value;
                    setPortInput(value);
                    const nextPort = Number(value.trim());
                    if (portInvalid && Number.isInteger(nextPort) && nextPort >= 1 && nextPort <= 65535) setPortInvalid(false);
                  }} />
                {portInput.trim() !== String(defaultWebServerPreference.port) && (
                  <IconButton size="icon-xs" label={i18n.text(messages.portReset)}
                    onClick={() => { setPortInput(String(defaultWebServerPreference.port)); setPortInvalid(false); }}>
                    <RotateCcw />
                  </IconButton>
                )}
              </div>
              {portInvalid && <FieldError id={`${id}-port-error`}>{i18n.text(messages.invalidPort)}</FieldError>}
            </Field>

            {(state.status !== "running" || isLoopbackHost(state.preference.host)) && normalizedDraftHost && (
              <WebAccessNetworkWarning host={normalizedDraftHost} passwordSet={state.auth.passwordSet} className="px-1" />
            )}
          </fieldset>
        </form>
      </Section>
    </>}
  </>;
}
