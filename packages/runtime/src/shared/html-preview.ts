import { z } from "zod";
import { coreChannel } from "./core.ts";

export const htmlPreviewScheme = "asterism-preview";
export const htmlPreviewSandboxHost = "sandbox";
export const htmlPreviewSandboxPath = "/frame.html";
export const htmlPreviewSandboxUrl = `${htmlPreviewScheme}://${htmlPreviewSandboxHost}${htmlPreviewSandboxPath}`;
export const htmlPreviewDirectoryHostPrefix = "dir-";
export const webPreviewPrefix = "/_asterism/preview/";

/** Temporary listeners serve plain HTTP. The frame policy needs a DNS name or an IPv4 host. */
export function webPreviewHost(url: Pick<URL, "protocol" | "hostname"> | null): string | undefined {
  if (url?.protocol === "http:" && /^[a-z0-9.-]+$/i.test(url.hostname)) return url.hostname;
}

export const htmlPreviewMountChannel = coreChannel("html-preview-mount");
export const htmlPreviewUnmountChannel = coreChannel("html-preview-unmount");

const nonEmptySafePath = z.string().min(1).refine(value => !value.includes("\0"), "A valid path is required.");

export const htmlPreviewMountInputSchema = z.strictObject({
  root: nonEmptySafePath,
  entry: nonEmptySafePath,
});

export const htmlPreviewMountOutputSchema = z.strictObject({
  token: z.string().min(1),
  url: z.string().min(1),
});

export const htmlPreviewUnmountInputSchema = z.strictObject({
  token: z.string().min(1),
});

/** Web preview is owned by the gateway, not routed to a runtime or an Electron window. */
export const webPreviewCommandSchema = z.discriminatedUnion("kind", [
  htmlPreviewMountInputSchema.extend({ kind: z.literal("html.mount"), id: z.uuid() }),
  z.strictObject({ kind: z.literal("html.unmount"), id: z.uuid() }),
]);
export type WebPreviewCommand = z.infer<typeof webPreviewCommandSchema>;
export type WebPreviewReply = { kind: "html.mounted"; id: string; url: string | null };

export interface HtmlPreviewBridge {
  readonly sandboxUrl: string;
  mountDirectory(root: string, entry: string): Promise<{ token: string; url: string }>;
  unmountDirectory(token: string): Promise<void>;
}
