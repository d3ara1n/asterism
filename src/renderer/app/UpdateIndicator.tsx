import { useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, CircleArrowUp } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { StatusIcon } from "@asterism-app/ui/ui/status";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { ProgressRing } from "@asterism-app/ui/ui/progress-ring";
import { updatesMessages as messages } from "../messages/updates";
import { useI18n } from "../shared/i18n";
import { fadeTransition } from "../shared/weave/motion";
import { useUpdates } from "../features/updates/state";
import { WhatsNewView } from "../features/updates/WhatsNew";
import { UpdateStatus, useUpdateSummary } from "../features/updates/controls";

/** The titlebar previews a release; installation always belongs to the reader. */
export function UpdateIndicator() {
  const i18n = useI18n();
  const { state, failure, indicator, showDetails } = useUpdates();
  const summary = useUpdateSummary();
  const [open, setOpen] = useState(false);
  const navigating = useRef(false);
  const titleId = useId();
  if (!state?.enabled) return null;
  const status = failure ? "error" : state.status;
  if (!open && !state.availableVersion && status !== "error") return null;

  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button ref={indicator} variant="ghost" size="icon-xs" className="shrink-0"
            aria-label={i18n.formatMessage(messages.indicatorLabel, { status: summary })}>
            <span className="relative size-4" aria-hidden="true">
              <AnimatePresence initial={false}>
                <motion.span key={status} className="absolute inset-0 flex items-center justify-center"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fadeTransition}>
                  {status === "downloading" ? <ProgressRing value={state.progress > 0 ? state.progress / 100 : "indeterminate"} className="text-primary-text" />
                    : status === "checking" || status === "restarting" ? <StatusIcon tone="progress" className="size-4" />
                    : status === "ready" ? <CircleArrowUp className="size-4 text-success" />
                    : <StatusIcon tone={status === "error" ? "error" : "neutral"} className="size-4" />}
                </motion.span>
              </AnimatePresence>
            </span>
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{summary}</TooltipContent>
    </Tooltip>
    <PopoverContent side="bottom" align="start" className="max-h-[var(--radix-popover-content-available-height)] w-[min(21rem,calc(100vw-2rem))] overflow-auto rounded-xl p-0 wrap-anywhere" aria-labelledby={titleId}
      onCloseAutoFocus={event => {
        if (navigating.current) {
          event.preventDefault();
          navigating.current = false;
        }
      }}>
      <h2 id={titleId} className="sr-only">{i18n.text(messages.title)}</h2>
      <WhatsNewView compact />
      <div className="space-y-3 p-4">
        <Button variant="secondary" className="w-full justify-between" onClick={() => {
          navigating.current = true;
          setOpen(false);
          showDetails();
        }}>{i18n.text(state.availableVersion ? messages.view : messages.title)}<ArrowRight /></Button>
        <UpdateStatus />
      </div>
    </PopoverContent>
  </Popover>;
}
