import { useCallback, useEffect, useState } from "react";
import { webAuthPaths } from "@asterism-app/runtime/shared/web-server";
import { isDesktopHost } from "../../host";

interface BrowserAuthStatus {
  readonly authEnabled: boolean;
  readonly authenticated: boolean;
}

let cachedStatus: BrowserAuthStatus | null = null;
let inflightStatus: Promise<BrowserAuthStatus> | null = null;
let signingOutIntentional = false;

export function isBrowserSigningOut(): boolean {
  return signingOutIntentional;
}

async function fetchBrowserAuthStatus(): Promise<BrowserAuthStatus> {
  if (cachedStatus) return cachedStatus;
  if (!inflightStatus) {
    inflightStatus = fetch(webAuthPaths.status, { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        if (!response.ok) return null;
        const data = await response.json() as Partial<BrowserAuthStatus>;
        return { authEnabled: data.authEnabled === true, authenticated: data.authenticated === true };
      })
      .catch(() => null)
      .then(status => {
        inflightStatus = null;
        if (status) {
          cachedStatus = status;
          return status;
        }
        return { authEnabled: false, authenticated: false };
      });
  }
  return inflightStatus;
}

export async function signOutBrowserSession(): Promise<void> {
  signingOutIntentional = true;
  try {
    await fetch(webAuthPaths.logout, { method: "POST", credentials: "same-origin" });
  } finally {
    cachedStatus = null;
    inflightStatus = null;
    window.location.replace(webAuthPaths.page);
  }
}

/** Tracks whether the current browser session is signed into a password-protected Web Access instance. */
export function useBrowserWebAuth() {
  const [signedIn, setSignedIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (isDesktopHost) return;
    let active = true;
    void fetchBrowserAuthStatus().then(status => {
      if (active) setSignedIn(status.authEnabled && status.authenticated);
    });
    return () => { active = false; };
  }, []);

  const signOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    await signOutBrowserSession();
  }, [signingOut]);

  return { signedIn, signingOut, signOut };
}
