import * as React from "react";
import * as ReactJsx from "react/jsx-runtime";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import * as ReactIntl from "react-intl";
import * as zod from "zod";
import * as Sonner from "sonner";
import * as Motion from "motion/react";
import * as Radix from "radix-ui";
import * as sdkContracts from "@asterism-app/sdk/contracts";
import * as sdkRenderer from "@asterism-app/sdk/renderer";
import sdkUi from "../shared/sdk-ui.tsx";
import { hostModules } from "@asterism-app/runtime/shared/host-modules.ts";
import { pluginAssetUrl, webPluginBasePath } from "./plugin-url.ts";

const fixed: Record<string, Record<string, unknown>> = {
  react: React, "react/jsx-runtime": ReactJsx, "react-dom": ReactDom, "react-dom/client": ReactDomClient,
  "react-intl": ReactIntl, zod, sonner: Sonner, "motion/react": Motion, "radix-ui": Radix,
  "@asterism-app/sdk/contracts": sdkContracts, "@asterism-app/sdk/renderer": sdkRenderer,
  "@asterism-app/sdk/ui": sdkUi,
};
for (const id of hostModules.renderer) if (!fixed[id]) throw new Error(`The host table lacks shared renderer module ${id}.`);

/** Plugin bundles resolve these imports to the host instances, keeping React, Radix providers, UI controls, toasts and motion settings single. */
export const hostRendererModules: Record<string, Record<string, unknown>> = { ...fixed };

let installed = false;
/** Install one complete map before plugin linking. The nonce authorizes this map, not arbitrary inline application scripts. */
export async function installPluginImportMap(publicModules: Readonly<Record<string, string>>): Promise<void> {
  if (installed) throw new Error("The plugin import map is already installed for this page.");
  (globalThis as Record<string, unknown>).__asterismRendererModules = hostRendererModules;
  // In Web mode the HTTP server pre-injects the import map before module scripts execute (required by Firefox/Safari).
  if (document.querySelector('script[type="importmap"][data-asterism-importmap]')) {
    const exportsBySpecifier = Object.fromEntries(
      Object.entries(hostRendererModules).map(([specifier, exports]) => [specifier, Object.keys(exports)]),
    );
    const response = await fetch(`${webPluginBasePath}host-exports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(exportsBySpecifier),
    });
    if (!response.ok) throw new Error(`Host module exports could not be registered (${response.status}).`);
    installed = true;
    return;
  }
  const imports: Record<string, string> = {};
  for (const [specifier, target] of Object.entries(publicModules)) imports[specifier] = pluginAssetUrl(target);
  for (const [specifier, exports] of Object.entries(hostRendererModules)) {
    const query = new URLSearchParams({ exports: JSON.stringify(Object.keys(exports)) });
    imports[specifier] = pluginAssetUrl(`host/${encodeURIComponent(specifier)}?${query}`);
  }
  const map = document.createElement("script");
  map.type = "importmap";
  const nonce = document.querySelector<HTMLMetaElement>('meta[name="asterism-importmap-nonce"]')?.content;
  if (!nonce) throw new Error("The document does not provide an import-map CSP nonce.");
  map.nonce = nonce;
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
  installed = true;
}
