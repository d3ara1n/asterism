import { Dialog, DialogContent, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { useI18n } from "../../shared/i18n";
import { updatesMessages as messages } from "../../messages/updates";
import { useUpdates } from "./state";
import { UpdateAction, UpdateError, UpdateNotesLink, UpdateStatus, UpdateVersions } from "./controls";
import { UpdateTitle, WhatsNewView } from "./WhatsNew";
import { commonMessages } from "@asterism-app/ui/messages/common";

export function UpdateDialog() {
  const i18n = useI18n();
  const { state, detailsOpen, setDetailsOpen, returnFocus, failure, installing, install, check, checking } = useUpdates();
  const failed = failure || state?.status === "error";
  return <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
    <DialogContent size="wide" aria-describedby={undefined} className="flex flex-col gap-0 overflow-hidden p-0"
      onCloseAutoFocus={event => {
        if (returnFocus.current?.isConnected) {
          event.preventDefault();
          returnFocus.current.focus({ preventScroll: true });
        }
      }}>
      <DialogTitle className="px-6 py-4 pr-12 text-base"><UpdateTitle /></DialogTitle>
      <div key={state?.availableVersion} tabIndex={0} className="min-h-0 overflow-y-auto overscroll-contain pb-5 focus-visible:outline-offset-[-2px]">
        <WhatsNewView />
        <div className="mx-6 mt-5 flex flex-wrap items-center justify-between gap-3">
          <UpdateVersions compact />
          <UpdateNotesLink />
        </div>
        {failed && <div className="mx-6 mt-3"><UpdateError /></div>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-4 border-t px-6 py-4">
        <div className="min-w-36 flex-1"><UpdateStatus /></div>
        {failed ? <StatefulButton busy={checking} onClick={() => void check()}>{i18n.text(commonMessages.retry)}</StatefulButton>
          : state?.availableVersion ? <StatefulButton disabled={state.status !== "ready" && !installing}
            busy={installing} busyLabel={i18n.text(messages.restarting)} onClick={() => void install()}>
            {i18n.text(messages.install)}
          </StatefulButton> : <UpdateAction />}
      </div>
    </DialogContent>
  </Dialog>;
}
