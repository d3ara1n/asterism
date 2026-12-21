import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { resolveWebPreviewFile } from "./web-preview.ts";

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), "asterism-web-preview-"));
  onTestFinished(() => rm(base, { recursive: true, force: true }));
  const root = join(await realpath(base), "site");
  await mkdir(root);
  return root;
}

it("resolves a directory index and its relative module beneath the mount prefix", async () => {
  const root = await fixture();
  const folder = join(root, "示例 1");
  await mkdir(folder);
  await writeFile(join(folder, "index.html"), "<script type=module src='./app.mjs'></script>");
  await writeFile(join(folder, "app.mjs"), "export {}");
  const url = `/mount/${encodeURIComponent("示例 1")}`;
  const directory = await resolveWebPreviewFile(root, "/mount/", `${url}?view=1`);
  expect(directory?.redirect).toBe(`${url}/?view=1`);
  const page = new URL(directory!.redirect!, "http://[::1]:8000");
  expect(await resolveWebPreviewFile(root, "/mount/", page.pathname)).toMatchObject({
    path: join(folder, "index.html"), redirect: undefined,
  });
  const script = new URL("./app.mjs?v=2", page);
  expect(await resolveWebPreviewFile(root, "/mount/", script.pathname + script.search)).toMatchObject({
    path: join(folder, "app.mjs"), type: "text/javascript; charset=utf-8",
  });
});

it("does not serve a sibling mount or non-preview content", async () => {
  const root = await fixture();
  await writeFile(join(root, "page.html"), "page");
  await writeFile(join(root, "notes.txt"), "notes");
  expect(await resolveWebPreviewFile(root, "/mount/", "/mount-2/page.html")).toBeNull();
  expect(await resolveWebPreviewFile(root, "/mount/", "/mount/notes.txt")).toBeNull();
});

it("keeps encoded paths and directory links inside the real preview root", async () => {
  const root = await fixture();
  const sibling = join(root, "..", "site-more");
  await mkdir(sibling);
  await writeFile(join(sibling, "index.html"), "other");
  await symlink(sibling, join(root, "linked"), "junction");
  expect(await resolveWebPreviewFile(root, "/mount/", "/mount/..%2Fsite-more/index.html")).toBeNull();
  expect(await resolveWebPreviewFile(root, "/mount/", "/mount/linked/index.html")).toBeNull();
});

it.skipIf(process.platform === "win32")("checks the real target of an implicit directory index", async () => {
  const root = await fixture();
  const sibling = join(root, "..", "outside.html");
  await writeFile(sibling, "other");
  await symlink(sibling, join(root, "index.html"));
  expect(await resolveWebPreviewFile(root, "/mount/", "/mount/")).toBeNull();
});
