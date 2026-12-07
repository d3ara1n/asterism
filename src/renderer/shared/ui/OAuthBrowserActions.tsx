import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Button } from "@asterism-app/ui/ui/button";
import { useI18n } from "../i18n";

export const oauthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  reopen: { id: "oauth.browser.reopen", defaultMessage: "Reopen browser" },
  desktopOnly: { id: "oauth.desktopOnly", defaultMessage: "OAuth sign-in uses a local loopback callback and must be completed in the desktop app." },
}));

export function openAuthorizationBrowser(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function OAuthBrowserActions({ url, onCancel, disabled }: { url?: string | null; onCancel(): void; disabled?: boolean }) {
  const i18n = useI18n();
  return <>
    {url && <Button type="button" variant="outline" size="sm" asChild>
      <a href={url} target="_blank" rel="noopener noreferrer">{i18n.text(oauthMessages.reopen)}</a>
    </Button>}
    <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>{i18n.text(commonMessages.cancel)}</Button>
  </>;
}
