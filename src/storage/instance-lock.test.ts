import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireInstanceLock, DataDirectoryLockedError } from "./instance-lock.ts";

describe("per-dataDir instance lock", () => {
  const dirs: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), "asterism-lock-"));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("rejects a second active instance against the same dataDir and allows re-acquiring after release", () => {
    const dir = tempDir();
    const first = acquireInstanceLock(dir, "desktop", { registerExit: false });
    try {
      expect(() => acquireInstanceLock(dir, "headless", { registerExit: false })).toThrow(DataDirectoryLockedError);
    } finally {
      first.release();
    }
    const second = acquireInstanceLock(dir, "headless", { registerExit: false });
    second.release();
  });

  it("reclaims a stale lock left behind by a dead process", () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".instance.lock"), JSON.stringify({
      pid: 999999,
      mode: "headless",
      startedAt: new Date(0).toISOString(),
      token: "dead-token",
    }));
    const lock = acquireInstanceLock(dir, "desktop", { alive: () => false, registerExit: false });
    lock.release();
  });

  it("allows concurrent instances on separate data directories", () => {
    const first = acquireInstanceLock(tempDir(), "desktop", { registerExit: false });
    const second = acquireInstanceLock(tempDir(), "headless", { registerExit: false });
    try {
      expect(first.lockPath).not.toBe(second.lockPath);
    } finally {
      first.release();
      second.release();
    }
  });
});
