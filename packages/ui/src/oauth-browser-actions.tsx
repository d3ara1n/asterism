import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages } from "./messages/common";
import { Button } from "./ui/button";

export const oauthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  reopen: { id: "oauth.browser.reopen", defaultMessage: "Reopen browser" },
  desktopOnly: { id: "oauth.desktopOnly", defaultMessage: "OAuth sign-in uses a local loopback callback and must be completed in the desktop app." },
}));

function safeAuthorizationUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function openAuthorizationBrowser(url: string) {
  const safe = safeAuthorizationUrl(url);
  if (!safe) throw new Error("Authorization URLs must use http or https.");
  window.open(safe, "_blank", "noopener,noreferrer");
}

export interface OAuthBrowserActionsProps {
  url?: string | null;
  onCancel(): void;
  disabled?: boolean;
}

export function OAuthBrowserActions({ url, onCancel, disabled }: OAuthBrowserActionsProps) {
  const i18n = useI18n();
  const safeUrl = safeAuthorizationUrl(url);
  return <>
    {safeUrl && <Button type="button" variant="outline" size="sm" asChild>
      <a href={safeUrl} target="_blank" rel="noopener noreferrer">{i18n.text(oauthMessages.reopen)}</a>
    </Button>}
    <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>{i18n.text(commonMessages.cancel)}</Button>
  </>;
}
