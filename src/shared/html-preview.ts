import { z } from "zod";
import { coreChannel } from "./core.ts";

export const htmlPreviewScheme = "asterism-preview";
export const htmlPreviewSandboxHost = "sandbox";
export const htmlPreviewSandboxPath = "/frame.html";
export const htmlPreviewSandboxUrl = `${htmlPreviewScheme}://${htmlPreviewSandboxHost}${htmlPreviewSandboxPath}`;
export const htmlPreviewDirectoryHostPrefix = "dir-";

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

export interface HtmlPreviewBridge {
  readonly sandboxUrl: string;
  mountDirectory(root: string, entry: string): Promise<{ token: string; url: string }>;
  unmountDirectory(token: string): Promise<void>;
}
