import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  useI18n,
  useRendererCalls,
  useRendererEvents,
} from "@asterism-app/sdk/renderer";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Spinner,
  StatusBadge,
  cn,
  commonMessages,
} from "@asterism-app/sdk/ui";
import { browserMessages } from "../messages/browser.ts";
import {
  BrowserStorageChanged,
  ClearBrowserProfile,
  GetBrowserStorageStatus,
  type BrowserStorageStatus,
} from "./contract.ts";
import { formatBytes } from "./url.ts";
import styles from "./browser.module.css";

export function BrowserSettingsPage() {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const events = useRendererEvents();

  const [storage, setStorage] = useState<BrowserStorageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const sub = events.subscribe(BrowserStorageChanged, { delivery: "latest" }, event => {
      if (active) setStorage(event.data);
    });
    void calls.invoke(GetBrowserStorageStatus, {}, {}).then(status => {
      if (active) setStorage(status);
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      active = false;
      sub.close();
    };
  }, [calls, events]);

  const handleClearProfile = () => {
    setBusy(true);
    setError(null);
    void calls.invoke(ClearBrowserProfile, {}, {})
      .then(updated => {
        setStorage(updated);
        setConfirmClear(false);
      })
      .catch(err => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div className={styles.settingsPage}>
      <SettingsSection
        title={i18n.formatMessage(browserMessages.settingsEngineTitle)}
        hint={i18n.formatMessage(browserMessages.settingsEngineHint)}
      >
        <SettingsGroup>
          <SettingsRow
            label={
              storage ? (
                <span className={styles.wrapRow}>
                  <StatusBadge tone={storage.available ? "success" : "warning"}>
                    {storage.available
                      ? i18n.formatMessage(browserMessages.settingsEngineReady)
                      : i18n.formatMessage(browserMessages.settingsEngineUnavailable)}
                  </StatusBadge>
                </span>
              ) : (
                <span className={cn("type-caption", styles.inlineRow)}><Spinner /></span>
              )
            }
          >
            {null}
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title={i18n.formatMessage(browserMessages.settingsProfileTitle)}
        hint={i18n.formatMessage(browserMessages.settingsProfileHint)}
      >
        <SettingsGroup>
          <SettingsRow
            label={
              storage ? (
                <span className={styles.monoPathNormal}>
                  {i18n.formatMessage(browserMessages.settingsProfilePartition)}
                </span>
              ) : (
                <span className={cn("type-caption", styles.inlineRow)}><Spinner /></span>
              )
            }
            hint={
              storage && i18n.formatMessage(browserMessages.settingsProfileStats, {
                pages: storage.activePages,
                size: formatBytes(storage.profileSizeBytes),
              })
            }
          >
            <Button type="button" variant="destructive" size="sm" disabled={busy || !storage?.available} onClick={() => setConfirmClear(true)}>
              <Trash2 />
              {i18n.formatMessage(browserMessages.settingsClearProfile)}
            </Button>
          </SettingsRow>
        </SettingsGroup>

        <AlertDialog open={confirmClear} onOpenChange={open => { if (!open && !busy) setConfirmClear(false); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{i18n.formatMessage(browserMessages.settingsClearProfile)}</AlertDialogTitle>
              <AlertDialogDescription>{i18n.formatMessage(browserMessages.settingsProfileHint)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>{i18n.formatMessage(commonMessages.cancel)}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" disabled={busy} onClick={event => { event.preventDefault(); handleClearProfile(); }}>
                {i18n.formatMessage(browserMessages.settingsClearProfileConfirm)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingsSection>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
