import { Fragment, useId, useState } from "react";
import { Copy, Eye, EyeOff, Globe, KeyRound, Lock, LockOpen } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@asterism-app/ui/ui/alert-dialog";
import { Button } from "@asterism-app/ui/ui/button";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { Field, FieldDescription, FieldError, FieldLabel } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@asterism-app/ui/ui/input-group";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { StatusText } from "@asterism-app/ui/ui/status";
import { Section } from "@asterism-app/ui/settings-layout";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { webServerPasswordSchema } from "../../../shared/web-server";
import { webAccessMessages as messages } from "../../messages/web-access";
import { useI18n } from "../../shared/i18n";
import { Fold, FoldPresence } from "../../shared/fold";
import { toast } from "../../shared/toast";
import { useWebAccess } from "./state";

const accessKeyAlphabet = "abcdefghjkmnpqrstuvwxyz23456789";

function generateAccessKey(): string {
  const limit = Math.floor(256 / accessKeyAlphabet.length) * accessKeyAlphabet.length;
  const chars: string[] = [];
  const batch = new Uint8Array(32);
  while (chars.length < 20) {
    crypto.getRandomValues(batch);
    for (const value of batch) {
      if (value < limit) {
        chars.push(accessKeyAlphabet[value % accessKeyAlphabet.length]!);
        if (chars.length === 20) break;
      }
    }
  }
  return `${chars.slice(0, 5).join("")}-${chars.slice(5, 10).join("")}-${chars.slice(10, 15).join("")}-${chars.slice(15, 20).join("")}`;
}

function formatSessionTimestamp(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** Manages the optional Web Access password and lists/revokes persistent signed-in browser sessions. */
export function WebAccessAuthSection() {
  const i18n = useI18n();
  const id = useId();
  const {
    state, savingPassword, clearingPassword, revokingAll, isRevokingSession,
    setPassword, clearPassword, revokeSession, revokeAllSessions,
  } = useWebAccess();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [visible, setVisible] = useState(false);
  const [revokeOnChange, setRevokeOnChange] = useState(true);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);

  if (!state) return null;

  const { passwordSet, sessions } = state.auth;
  const authBusy = savingPassword || clearingPassword || revokingAll;
  const passwordInputId = `${id}-password`;
  const revokeCheckboxId = `${id}-revoke-sessions`;

  const openEditor = () => {
    setDraft("");
    setVisible(false);
    setRevokeOnChange(true);
    setPasswordInvalid(false);
    setEditing(true);
  };

  const closeEditor = () => {
    setEditing(false);
    setDraft("");
    setVisible(false);
    setPasswordInvalid(false);
  };

  const handleGenerate = () => {
    setDraft(generateAccessKey());
    setVisible(true);
    setPasswordInvalid(false);
  };

  const handleCopyDraft = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      toast.success(i18n.text(messages.authPasswordCopied));
    } catch {
      toast.error(i18n.text(messages.authPasswordCopyFailed));
    }
  };

  const handleSave = async () => {
    const parsed = webServerPasswordSchema.safeParse(draft);
    if (!parsed.success) {
      setPasswordInvalid(true);
      return;
    }
    const result = await setPassword({ password: parsed.data, revokeSessions: passwordSet ? revokeOnChange : true });
    if (result) {
      closeEditor();
      toast.success(i18n.text(messages.authPasswordSaved));
    }
  };

  const handleRemove = async () => {
    const result = await clearPassword();
    if (result) {
      setConfirmRemove(false);
      closeEditor();
    }
  };

  const handleRevokeAll = async () => {
    const result = await revokeAllSessions();
    if (result) setConfirmRevokeAll(false);
  };

  return <>
    <Section title={i18n.text(messages.authTitle)}>
      <ItemGroup className="surface-group">
        <Item>
          <ItemContent className="min-w-0 gap-1">
            <StatusText tone={passwordSet ? "success" : "neutral"} icon={passwordSet ? Lock : LockOpen}>
              {i18n.text(passwordSet ? messages.authProtected : messages.authUnprotected)}
            </StatusText>
            <ItemDescription>
              {i18n.text(passwordSet ? messages.authProtectedHint : messages.authUnprotectedHint)}
            </ItemDescription>
          </ItemContent>
          {!editing && <ItemActions className="shrink-0 gap-2">
            {passwordSet && (
              <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive"
                disabled={authBusy} onClick={() => setConfirmRemove(true)}>
                {i18n.text(messages.authRemovePassword)}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={authBusy} onClick={openEditor}>
              {i18n.text(passwordSet ? messages.authChangePassword : messages.authSetPassword)}
            </Button>
          </ItemActions>}
        </Item>

        <FoldPresence>{editing && <Fold key="password-editor">
          <ItemSeparator />
          <form className="p-4" onSubmit={event => { event.preventDefault(); void handleSave(); }}>
            <fieldset disabled={savingPassword} className="flex flex-col gap-4">
              <Field data-invalid={passwordInvalid}>
                <FieldLabel htmlFor={passwordInputId}>
                  {i18n.text(passwordSet ? messages.authNewPasswordLabel : messages.authPasswordLabel)}
                </FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    id={passwordInputId}
                    type={visible ? "text" : "password"}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    placeholder={i18n.text(messages.authPasswordPlaceholder)}
                    aria-invalid={passwordInvalid}
                    aria-describedby={passwordInvalid ? `${passwordInputId}-error` : `${passwordInputId}-hint`}
                    value={draft}
                    onChange={event => {
                      const next = event.target.value;
                      setDraft(next);
                      if (passwordInvalid && webServerPasswordSchema.safeParse(next).success) setPasswordInvalid(false);
                    }}
                  />
                  <InputGroupAddon align="inline-end">
                    {draft.length > 0 && (
                      <IconButton type="button" size="icon-xs" label={i18n.text(messages.authCopyPassword)}
                        onClick={() => { void handleCopyDraft(); }}>
                        <Copy aria-hidden="true" />
                      </IconButton>
                    )}
                    <IconButton type="button" size="icon-xs"
                      label={i18n.text(visible ? messages.authHidePassword : messages.authShowPassword)}
                      aria-controls={passwordInputId}
                      onClick={() => setVisible(previous => !previous)}>
                      {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                    </IconButton>
                  </InputGroupAddon>
                </InputGroup>
                {passwordInvalid && <FieldError id={`${passwordInputId}-error`}>{i18n.text(messages.authInvalidPassword)}</FieldError>}
                <FieldDescription id={`${passwordInputId}-hint`}>{i18n.text(messages.authPasswordHint)}</FieldDescription>
              </Field>

              {passwordSet && sessions.length > 0 && (
                <Field orientation="horizontal">
                  <Checkbox id={revokeCheckboxId} checked={revokeOnChange}
                    onCheckedChange={checked => setRevokeOnChange(checked === true)} />
                  <FieldLabel htmlFor={revokeCheckboxId} className="font-normal">
                    {i18n.text(messages.authRevokeOnChange)}
                  </FieldLabel>
                </Field>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" size="sm" variant="outline" onClick={handleGenerate}>
                  <KeyRound aria-hidden="true" />{i18n.text(messages.authGenerateKey)}
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="ghost" onClick={closeEditor}>
                    {i18n.formatMessage(commonMessages.cancel)}
                  </Button>
                  <StatefulButton type="submit" size="sm" busy={savingPassword}>
                    {i18n.text(messages.authSavePassword)}
                  </StatefulButton>
                </div>
              </div>
            </fieldset>
          </form>
        </Fold>}</FoldPresence>
      </ItemGroup>

      <FoldPresence>{passwordSet && <Fold key="sessions">
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="type-label text-muted-foreground">{i18n.text(messages.authSessionsTitle)}</h3>
            {sessions.length > 0 && (
              <Button type="button" size="xs" variant="ghost" className="text-destructive hover:text-destructive"
                disabled={authBusy} onClick={() => setConfirmRevokeAll(true)}>
                {i18n.text(messages.authRevokeAll)}
              </Button>
            )}
          </div>
          {sessions.length === 0 ? (
            <EmptyState icon={<Globe aria-hidden="true" />} label={i18n.text(messages.authSessionsEmpty)} className="surface-group py-6" />
          ) : (
            <ItemGroup className="surface-group">
              {sessions.map((session, index) => {
                const lastSeen = i18n.formatMessage(messages.authSessionLastSeen, {
                  time: formatSessionTimestamp(session.lastSeenAt, i18n.locale),
                });
                const detail = session.activeConnections > 0
                  ? `${i18n.formatMessage(messages.authSessionActive, { count: session.activeConnections })} · ${lastSeen}`
                  : lastSeen;
                const revoking = isRevokingSession(session.id);
                return <Fragment key={session.id}>
                  {index > 0 && <ItemSeparator />}
                  <Item size="sm">
                    <ItemContent className="min-w-0 gap-0.5">
                      <span className="truncate text-sm font-medium text-foreground">{session.label}</span>
                      <ItemDescription className="truncate text-xs">{detail}</ItemDescription>
                    </ItemContent>
                    <ItemActions className="shrink-0">
                      <StatefulButton type="button" size="sm" variant="ghost" busy={revoking}
                        disabled={authBusy && !revoking}
                        onClick={() => { void revokeSession(session.id); }}>
                        {i18n.text(messages.authRevoke)}
                      </StatefulButton>
                    </ItemActions>
                  </Item>
                </Fragment>;
              })}
            </ItemGroup>
          )}
        </div>
      </Fold>}</FoldPresence>
    </Section>

    <AlertDialog open={confirmRemove} onOpenChange={open => { if (!open && !clearingPassword) setConfirmRemove(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(messages.authRemoveTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.text(messages.authRemoveDescription)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={clearingPassword}>{i18n.formatMessage(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction asChild>
            <StatefulButton variant="destructive" busy={clearingPassword}
              onClick={event => { event.preventDefault(); void handleRemove(); }}>
              {i18n.text(messages.authRemovePassword)}
            </StatefulButton>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={confirmRevokeAll} onOpenChange={open => { if (!open && !revokingAll) setConfirmRevokeAll(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(messages.authRevokeAllTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.text(messages.authRevokeAllDescription)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={revokingAll}>{i18n.formatMessage(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction asChild>
            <StatefulButton variant="destructive" busy={revokingAll}
              onClick={event => { event.preventDefault(); void handleRevokeAll(); }}>
              {i18n.text(messages.authRevokeAll)}
            </StatefulButton>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
