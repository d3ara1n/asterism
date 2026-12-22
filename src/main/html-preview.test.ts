import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decideSubframeNavigation, HtmlPreviewRegistry } from "./html-preview.ts";
import { htmlPreviewSandboxUrl } from "@asterism-app/runtime/shared/html-preview.ts";

describe("HtmlPreviewRegistry", () => {
  let root: string;
  let registry: HtmlPreviewRegistry;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "asterism-html-preview-"));
    registry = new HtmlPreviewRegistry();
    await mkdir(join(root, "sub dir"), { recursive: true });
    await writeFile(join(root, "index.html"), "<h1>hi</h1>");
    await writeFile(join(root, "sub dir", "demo page.html"), "<p>demo</p>");
  });

  afterEach(async () => {
    registry.clear();
    await rm(root, { recursive: true, force: true });
  });

  it("resolves sandbox frame URLs only for the exact shell path", async () => {
    expect(await registry.resolveUrl(`${htmlPreviewSandboxUrl}?id=abc`)).toEqual({ kind: "sandbox" });
    expect(await registry.resolveUrl("asterism-preview://sandbox/other.html")).toEqual({ kind: "not-found" });
  });

  it("mounts a directory with an isolated token origin and resolves nested encoded paths", async () => {
    const mount = await registry.mount(root, "sub dir/demo page.html");
    expect(mount.url).toBe(`asterism-preview://dir-${mount.token}/sub%20dir/demo%20page.html`);

    const resolved = await registry.resolveUrl(mount.url);
    expect(resolved.kind).toBe("file");
    if (resolved.kind === "file") {
      expect(resolved.path.endsWith(join("sub dir", "demo page.html"))).toBe(true);
    }

    const sibling = await registry.resolveUrl(`asterism-preview://dir-${mount.token}/index.html`);
    expect(sibling.kind).toBe("file");
    if (sibling.kind === "file") {
      expect(sibling.path.endsWith("index.html")).toBe(true);
    }
  });

  it("rejects path traversal on mount and resolution", async () => {
    await expect(registry.mount(root, "../outside.html")).rejects.toThrow();
    await expect(registry.mount("relative/path", "index.html")).rejects.toThrow();

    const mount = await registry.mount(root, "index.html");
    expect(await registry.resolveUrl(`asterism-preview://dir-${mount.token}/..%2f..%2fetc/passwd`)).toEqual({ kind: "not-found" });
    expect(await registry.resolveUrl(`asterism-preview://dir-${mount.token}/%00index.html`)).toEqual({ kind: "not-found" });
  });

  it.skipIf(process.platform === "win32")("rechecks the actual file when a mounted entry becomes an outside link", async () => {
    const directory = join(root, "sub dir");
    const entry = "demo page.html";
    const mount = await registry.mount(directory, entry);
    await rm(join(directory, entry));
    await symlink(join(root, "index.html"), join(directory, entry));
    expect(await registry.resolveUrl(mount.url)).toEqual({ kind: "not-found" });
  });

  it("revokes mounted origins on unmount and clear", async () => {
    const first = await registry.mount(root, "index.html");
    const second = await registry.mount(root, "index.html");
    expect(registry.size).toBe(2);

    registry.unmount(first.token);
    expect(await registry.resolveUrl(first.url)).toEqual({ kind: "not-found" });
    expect((await registry.resolveUrl(second.url)).kind).toBe("file");

    registry.clear();
    expect(await registry.resolveUrl(second.url)).toEqual({ kind: "not-found" });
    expect(registry.size).toBe(0);
  });
});

describe("decideSubframeNavigation", () => {
  it("allows initial iframe mount for preview URLs while blocking host schemes", () => {
    expect(decideSubframeNavigation("", `${htmlPreviewSandboxUrl}?id=1`)).toEqual({ action: "allow" });
    expect(decideSubframeNavigation("about:blank", "asterism-preview://dir-aaa/index.html")).toEqual({ action: "allow" });
    expect(decideSubframeNavigation("", "asterism-plugin://app/index.html")).toEqual({ action: "deny" });
    expect(decideSubframeNavigation("", "file:///etc/passwd")).toEqual({ action: "deny" });
  });

  it("keeps the offline sandbox frame locked to its exact shell path", () => {
    expect(decideSubframeNavigation(`${htmlPreviewSandboxUrl}?id=1`, `${htmlPreviewSandboxUrl}?id=2`)).toEqual({ action: "allow" });
    expect(decideSubframeNavigation(`${htmlPreviewSandboxUrl}?id=1`, "https://example.com")).toEqual({ action: "deny" });
    expect(decideSubframeNavigation(`${htmlPreviewSandboxUrl}?id=1`, "asterism-preview://dir-aaa/index.html")).toEqual({ action: "deny" });
  });

  it("allows same-mount navigation in directory previews and routes external links to the system browser", () => {
    const base = "asterism-preview://dir-aaa/index.html";
    expect(decideSubframeNavigation(base, "asterism-preview://dir-aaa/about.html")).toEqual({ action: "allow" });
    expect(decideSubframeNavigation(base, "asterism-preview://dir-bbb/index.html")).toEqual({ action: "deny" });
    expect(decideSubframeNavigation(base, "https://example.com/docs")).toEqual({ action: "open-external", url: "https://example.com/docs" });
    expect(decideSubframeNavigation(base, "javascript:alert(1)")).toEqual({ action: "deny" });
  });
});
