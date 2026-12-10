import { useCallback, useEffect, useState } from "react";
import { isDesktopHost } from "../../host";

interface BrowserAuthStatus {
  readonly authEnabled: boolean;
  readonly authenticated: boolean;
}

let cachedStatus: BrowserAuthStatus | null = null;
let inflightStatus: Promise<BrowserAuthStatus> | null = null;

async function fetchBrowserAuthStatus(): Promise<BrowserAuthStatus> {
  if (cachedStatus) return cachedStatus;
  if (!inflightStatus) {
    inflightStatus = fetch("/_asterism/auth/status", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        if (!response.ok) return { authEnabled: false, authenticated: false };
        const data = await response.json() as Partial<BrowserAuthStatus>;
        return { authEnabled: data.authEnabled === true, authenticated: data.authenticated === true };
      })
      .catch(() => ({ authEnabled: false, authenticated: false }))
      .then(status => {
        cachedStatus = status;
        return status;
      });
  }
  return inflightStatus;
}

export async function signOutBrowserSession(): Promise<void> {
  try {
    await fetch("/_asterism/auth/logout", { method: "POST", credentials: "same-origin" });
  } finally {
    cachedStatus = null;
    inflightStatus = null;
    window.location.replace("/_asterism/auth");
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
