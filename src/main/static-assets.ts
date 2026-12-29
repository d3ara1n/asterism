import { open, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

function mimeType(filePath: string): string {
  return mimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

/** Desktop and HTTP consume the same file bytes and media type, including deep pnpm store paths. */
export async function staticAsset(file: string, headOnly: boolean): Promise<Response> {
  try { return await fileResponse(file, headOnly); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return new Response(null, { status: 404 });
    console.error("Static asset lookup failed.", file, error);
    return new Response(null, { status: 500 });
  }
}

async function fileResponse(file: string, headOnly: boolean): Promise<Response> {
  const info = await stat(file);
  if (!info.isFile()) return new Response(null, { status: 404 });
  const type = mimeType(file);
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Content-Length": String(info.size),
    "X-Content-Type-Options": "nosniff",
  };
  if (type.startsWith("text/html")) headers["X-Frame-Options"] = "DENY";
  if (headOnly) return new Response(null, { headers });
  // Surface open failures before committing the response headers.
  const stream = (await open(file, "r")).createReadStream();
  stream.on("error", error => { console.error("Static asset read failed.", file, error); });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { headers });
}

export async function pluginAsset(root: string | null | undefined, subpath: string, headOnly: boolean): Promise<Response> {
  if (!root) return new Response(null, { status: 404 });
  let decoded: string;
  try { decoded = decodeURIComponent(subpath); }
  catch { return new Response(null, { status: 400 }); }
  const file = resolve(root, `./${decoded}`);
  const inside = pathWithin(root, file);
  if (!inside || inside.includes(":")) return new Response(null, { status: 404 });
  return staticAsset(file, headOnly);
}
