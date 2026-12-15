import { useState } from "react";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Row } from "@asterism-app/ui/settings-layout";
import { Button } from "@asterism-app/ui/ui/button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@asterism-app/ui/ui/dialog";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { Input } from "@asterism-app/ui/ui/input";
import { feedbackEmailLimit, feedbackTextLimit } from "@asterism-app/runtime/shared/user-feedback";
import { settingsMessages as messages } from "../../messages/settings";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { host } from "../../host";

export function UserFeedbackRow() {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = async () => {
    if (sending || !message.trim()) return;
    setSending(true);
    setFailed(false);
    try {
      await host.sendUserFeedback(message, contactEmail.trim() || undefined);
      setOpen(false);
      setMessage("");
      setContactEmail("");
      toast.success(i18n.text(messages.feedbackSent));
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };
  return <Row label={i18n.text(messages.feedbackTitle)}>
    <Dialog open={open} onOpenChange={value => {
      if (sending) return;
      setOpen(value);
      if (!value) { setMessage(""); setContactEmail(""); setFailed(false); }
    }}>
      <DialogTrigger asChild><Button variant="outline" size="sm">{i18n.text(messages.feedbackOpen)}</Button></DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{i18n.text(messages.feedbackTitle)}</DialogTitle>
          <DialogDescription>{i18n.text(messages.feedbackPrivacy)}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={event => { event.preventDefault(); void send(); }}>
          <label className="grid gap-2 type-label">{i18n.text(messages.feedbackPrompt)}
            <Textarea rows={5} className="field-sizing-fixed" maxLength={feedbackTextLimit} required readOnly={sending}
              value={message} onChange={event => setMessage(event.target.value)} />
          </label>
          <label className="grid gap-2 type-label">{i18n.text(messages.feedbackEmail)}
            <Input type="email" autoComplete="off" spellCheck={false} maxLength={feedbackEmailLimit} readOnly={sending}
              value={contactEmail} onChange={event => setContactEmail(event.target.value)} />
          </label>
          {failed && <p role="alert" className="type-caption text-destructive">{i18n.text(messages.feedbackFailed)}</p>}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={sending}>{i18n.text(commonMessages.cancel)}</Button></DialogClose>
            <StatefulButton type="submit" busy={sending} disabled={!message.trim()}
              busyLabel={i18n.text(messages.feedbackSending)}>{i18n.text(messages.feedbackSend)}</StatefulButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </Row>;
}
