import { randomUUID } from "node:crypto";
import { closeSync, constants, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { applicationStorage } from "../shared/application.ts";

export type InstanceMode = "desktop" | "headless";

export interface InstanceLockOwner {
  readonly pid: number;
  readonly mode: InstanceMode;
  readonly startedAt: string;
  readonly token: string;
}

export interface InstanceLock {
  readonly dataDir: string;
  readonly lockPath: string;
  release(): void;
}

export class DataDirectoryLockedError extends Error {
  constructor(
    readonly dataDir: string,
    readonly owner: InstanceLockOwner | null,
  ) {
    const holder = owner ? ` (${owner.mode}, pid ${owner.pid})` : "";
    super(`Asterism data directory "${dataDir}" is already in use by another instance${holder}. Close the running instance or pass --data-dir to use a separate directory.`);
    this.name = "DataDirectoryLockedError";
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function readLockOwner(lockPath: string): InstanceLockOwner | null {
  try {
    const raw = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<InstanceLockOwner>;
    if (
      typeof raw.pid === "number"
      && Number.isInteger(raw.pid)
      && raw.pid > 0
      && (raw.mode === "desktop" || raw.mode === "headless")
      && typeof raw.startedAt === "string"
      && typeof raw.token === "string"
    ) {
      return raw as InstanceLockOwner;
    }
  } catch { /* Treat missing or partially written lock files conservatively below. */ }
  return null;
}

function isStaleLock(lockPath: string, owner: InstanceLockOwner | null, alive: (pid: number) => boolean): boolean {
  if (owner) return !alive(owner.pid);
  try {
    const ageMs = Date.now() - statSync(lockPath).mtimeMs;
    return ageMs > 2_000;
  } catch {
    return true;
  }
}

/**
 * Acquire an exclusive per-dataDir instance lock shared by desktop GUI and headless runtimes.
 * Prevents concurrent writes to SQLite, JSON configuration, and in-memory session state while allowing
 * multiple instances to run concurrently against distinct data directories.
 */
export function acquireInstanceLock(
  dataDir: string,
  mode: InstanceMode,
  options: { alive?: (pid: number) => boolean; registerExit?: boolean } = {},
): InstanceLock {
  const root = resolve(dataDir);
  mkdirSync(root, { recursive: true });
  const lockPath = join(root, applicationStorage.instanceLockFile);
  const alive = options.alive ?? isProcessAlive;
  const owner: InstanceLockOwner = {
    pid: process.pid,
    mode,
    startedAt: new Date().toISOString(),
    token: randomUUID(),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    let fd: number | undefined;
    try {
      fd = openSync(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
      writeFileSync(fd, `${JSON.stringify(owner)}\n`, "utf8");
      closeSync(fd);
      fd = undefined;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        if (options.registerExit !== false) process.off("exit", release);
        const current = readLockOwner(lockPath);
        if (current && current.token !== owner.token) return;
        try { unlinkSync(lockPath); } catch { /* Already removed. */ }
      };
      if (options.registerExit !== false) process.once("exit", release);
      return { dataDir: root, lockPath, release };
    } catch (error) {
      if (fd !== undefined) {
        try { closeSync(fd); } catch { /* Ignore close failure after write failure. */ }
      }
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      const existing = readLockOwner(lockPath);
      if (attempt === 0 && isStaleLock(lockPath, existing, alive)) {
        try { unlinkSync(lockPath); } catch { /* Another process may have reclaimed it. */ }
        continue;
      }
      throw new DataDirectoryLockedError(root, existing);
    }
  }
  throw new DataDirectoryLockedError(root, readLockOwner(lockPath));
}
