/// <reference types="vite/client" />
import tailwindBrowserUrl from "@tailwindcss/browser?url";

let tailwindRuntimePromise: Promise<string> | null = null;

/** Lazily load the plugin-bundled offline Tailwind v4 browser runtime once per renderer session. */
export function loadTailwindRuntime(): Promise<string> {
  if (!tailwindRuntimePromise) {
    tailwindRuntimePromise = fetch(tailwindBrowserUrl).then(async response => {
      if (!response.ok) throw new Error(`Tailwind runtime asset could not be loaded (${response.status}).`);
      return response.text();
    }).catch(error => {
      tailwindRuntimePromise = null;
      throw error;
    });
  }
  return tailwindRuntimePromise;
}
