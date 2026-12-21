import { webPreviewHost, webPreviewPrefix } from "./html-preview.ts";

/** Replaced when a document is served, not fixed into the distributed HTML. */
export const rendererNoncePlaceholder = "__ASTERISM_IMPORTMAP_NONCE__";

const cspMetaPattern = /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*"\s*\/?>/i;
const nonceMetaPattern = /<meta\s+name="asterism-importmap-nonce"\s+content="([^"]+)"\s*\/?>/i;
const firstScriptPattern = /<script\b/i;

export function webContentSecurityPolicy(nonce: string, origin?: string): string {
  // Each mount owns a different port. Restrict frame loads to the preview namespace on this host.
  const host = origin && webPreviewHost(new URL(origin));
  const frames = host ? `http://${host}:*${webPreviewPrefix}` : "'none'";
  return `default-src 'self'; script-src 'self' 'nonce-${nonce}'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self'; connect-src 'self' ws: wss:; frame-src ${frames}; object-src 'none'; base-uri 'none'; form-action 'none'`;
}

/**
 * Inject an HTML import map before the first script tag so browsers that disallow adding import maps
 * after module scripts start loading (such as Firefox) resolve bare plugin peer imports natively.
 */
export function injectImportMap(html: string, nonce: string, imports: Readonly<Record<string, string>>): string {
  const payload = JSON.stringify({ imports }).replaceAll("</", "<\\/");
  const tag = `<script type="importmap" data-asterism-importmap nonce="${nonce}">${payload}</script>\n    `;
  if (firstScriptPattern.test(html)) return html.replace(firstScriptPattern, `${tag}<script`);
  return html.replace(/<\/head>/i, `${tag}</head>`);
}

export function rendererDocument(
  html: string,
  nonce: string,
  mode: "desktop" | "web" = "desktop",
  imports?: Readonly<Record<string, string>>,
  origin?: string,
): string {
  if (mode === "web") {
    let result = html.replace(cspMetaPattern, `<meta http-equiv="Content-Security-Policy" content="${webContentSecurityPolicy(nonce, origin)}" />`);
    result = result.replaceAll(rendererNoncePlaceholder, nonce);
    return imports ? injectImportMap(result, nonce, imports) : result;
  }
  return html.replaceAll(rendererNoncePlaceholder, nonce);
}

/** Rewrite an already-rendered Vite dev document for same-origin web serving while preserving its existing script nonce. */
export function webDevDocument(html: string, imports?: Readonly<Record<string, string>>, origin?: string): string {
  const nonce = nonceMetaPattern.exec(html)?.[1];
  if (!nonce) return html;
  const withCsp = html.replace(cspMetaPattern, `<meta http-equiv="Content-Security-Policy" content="${webContentSecurityPolicy(nonce, origin)}" />`);
  return imports ? injectImportMap(withCsp, nonce, imports) : withCsp;
}
