import { useEffect, useRef, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { useI18n, useRendererObject } from "@asterism-app/sdk/renderer";
import { Button, Input, cn } from "@asterism-app/sdk/ui";
import { PasswordPrompt, type PasswordRequest } from "../../filesystem/askpass-contract";
import { askpassMessages as messages } from "../../messages/askpass";
import { ComposerHud } from "./ComposerHud";
import styles from "../agent.module.css";
import shared from "../../shared/shared.module.css";

type Prompt = { request: PasswordRequest; reply(password: string | null): void };

export function AskpassHud() {
  const i18n = useI18n();
  const { openChannel } = useRendererObject();
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [collapsed, setCollapsed] = useState<string | null>(null);
  useEffect(() => {
    const channel = openChannel(PasswordPrompt);
    const unsubscribe = channel.onMessage(request => setPrompt(request && {
      request, reply: password => channel.send({ id: request.id, password }),
    }));
    let mounted = true;
    void channel.closed.then(() => { if (mounted) setPrompt(null); });
    return () => { mounted = false; unsubscribe(); channel.close(); };
  }, [openChannel]);
  const open = !!prompt && prompt.request.id !== collapsed;
  const title = i18n.text(messages.title);
  return <ComposerHud visible={!!prompt} label={title} open={open}
    onToggle={() => setCollapsed(open ? prompt.request.id : null)}
    header={<>
      <LockKeyhole aria-hidden className={shared.iconSm} />
      <span role="status" className={cn(styles.hudSummary, "type-label")}>{title}</span>
    </>}>
    {prompt && <PasswordForm key={prompt.request.id} {...prompt} />}
  </ComposerHud>;
}

/** Keep the value in the mounted input only, outside conversation drafts and retained view state. */
function PasswordForm({ request, reply }: Prompt) {
  const i18n = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const answer = (cancel: boolean) => {
    const field = input.current;
    if (!field || pending) return;
    const password = cancel ? null : field.value;
    field.value = "";
    setPending(true);
    reply(password);
  };
  return <form className={styles.askpass} autoComplete="off"
    onSubmit={event => { event.preventDefault(); answer(false); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); answer(true); }
    }}>
    <div className={cn("type-caption", shared.muted)}>{i18n.text(messages.command)}</div>
    <pre dir="ltr" className={cn("type-code", styles.askpassCommand)}>{request.command}</pre>
    <div className={styles.askpassActions}>
      <Input ref={input} type="password" autoComplete="off" required disabled={pending}
        aria-label={i18n.text(messages.password)} placeholder={i18n.text(messages.password)} />
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => answer(true)}>{i18n.text(messages.cancel)}</Button>
      <Button type="submit" size="sm" disabled={pending}>{i18n.text(messages.confirm)}</Button>
    </div>
  </form>;
}
