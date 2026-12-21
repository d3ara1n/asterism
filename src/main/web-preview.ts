import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { planMediaResponse } from "@asterism-app/runtime/shared/media.ts";
import { webPreviewPrefix } from "@asterism-app/runtime/shared/html-preview.ts";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";

const previewTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".apng": "image/apng", ".gif": "image/gif",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".otf": "font/otf", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg",
  ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac",
  ".mp4": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".vtt": "text/vtt",
};

/** Resolve each request against the live tree, including the final index.html symlink. */
export async function resolveWebPreviewFile(root: string, prefix: string, requestPath: string) {
  const pathname = requestPath.split("?", 1)[0]!;
  if (!pathname.startsWith(prefix)) return null;
  const relative = decodeURIComponent(pathname.slice(prefix.length));
  if (relative.startsWith("/") || /[\\:\0]/u.test(relative) || relative.split("/").includes("..")) return null;
  let path = await realpath(join(root, relative));
  if (pathWithin(root, path) === null) return null;
  let info = await stat(path);
  const directory = info.isDirectory();
  if (directory) {
    path = await realpath(join(path, "index.html"));
    if (pathWithin(root, path) === null) return null;
    info = await stat(path);
  }
  const type = previewTypes[directory ? ".html" : extname(relative).toLowerCase()];
  if (!info.isFile() || !type || type !== previewTypes[extname(path).toLowerCase()]) return null;
  // A trailing slash makes the browser resolve relative resources inside the directory.
  const redirect = directory && !pathname.endsWith("/") ? `${pathname}/${requestPath.slice(pathname.length)}` : undefined;
  return { path, type, size: info.size, redirect };
}

export async function mountWebPreview(options: {
  host: string;
  origin: string;
  root: string;
  entry: string;
  signal: AbortSignal;
  authorize: (req: IncomingMessage) => boolean;
}): Promise<{ url: string; close(): Promise<void> }> {
  const { signal } = options;
  signal.throwIfAborted();
  if (!isAbsolute(options.root)) throw new Error("An absolute preview root is required.");
  const root = await realpath(options.root);
  const prefix = `${webPreviewPrefix}${randomBytes(24).toString("hex")}/`;
  const entry = prefix + options.entry.replaceAll("\\", "/").replace(/^\/+/u, "").split("/").map(encodeURIComponent).join("/");
  const file = await resolveWebPreviewFile(root, prefix, entry);
  if (!file?.type.startsWith("text/html")) throw new Error("The preview entry must be an HTML file inside the directory.");

  const url = new URL(options.origin);
  const policy = [
    "sandbox allow-scripts allow-same-origin", "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "connect-src 'self'",
    "img-src 'self' data: blob:", "font-src 'self' data: blob:", "media-src 'self'",
    "frame-src 'none'", "worker-src 'none'", `frame-ancestors ${url.origin}`,
  ].join("; ");
  url.pathname = file.redirect ?? entry;
  signal.throwIfAborted();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "document-domain=()");
    try {
      if (req.headers.host?.toLowerCase() !== url.host || !options.authorize(req)) {
        res.writeHead(403).end();
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }
      const target = await resolveWebPreviewFile(root, prefix, req.url ?? "");
      if (res.destroyed) return;
      if (!target) { res.writeHead(404).end(); return; }
      if (target.redirect) { res.writeHead(302, { Location: target.redirect }).end(); return; }
      const plan = planMediaResponse(target.size, target.type, req.method, req.headers.range);
      res.writeHead(plan.status, { ...plan.headers, "Content-Security-Policy": policy });
      if (!plan.range) { res.end(); return; }
      const { offset, length } = plan.range;
      await pipeline(createReadStream(target.path, { start: offset, end: offset + length - 1 }), res);
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end();
    }
  });

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= new Promise<void>(done => {
    signal.removeEventListener("abort", close);
    server.close(() => done());
    server.closeAllConnections();
  });
  try {
    // Finish binding before closing: the host name may still be resolving when the view leaves.
    server.listen(0, options.host);
    await once(server, "listening");
    signal.throwIfAborted();
    signal.addEventListener("abort", close, { once: true });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No TCP address for the preview.");
    url.port = String(address.port);
    return { url: url.href, close };
  } catch (error) {
    await close();
    throw error;
  }
}
