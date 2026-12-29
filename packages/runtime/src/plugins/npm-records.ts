import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { applicationStorage } from "../shared/application.ts";
import { readJson } from "../storage/files.ts";

export const installationId = z.uuid();
export const installationFile = "asterism-installation.json";
const files = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"] as const;
const receiptSchema = z.object({ pluginId: z.string().min(1), package: z.object({ name: z.string(), version: z.string() }) });
const recordDirectory = (root: string, id: string) => join(root, applicationStorage.pluginInstallationRecordsDirectory, id);

function readReceipt(root: string, id: string) {
  const raw = readJson(join(recordDirectory(root, id), installationFile));
  return raw === undefined ? null : receiptSchema.parse(raw);
}

/** Recovery retains exact dependency selection and approvals, not downloaded code or user registry credentials. */
export function saveManagedRecord(npmRoot: string, installation: string, directory: string): void {
  const destination = recordDirectory(npmRoot, installation);
  mkdirSync(destination, { recursive: true });
  for (const file of [installationFile, ...files]) copyFileSync(join(directory, file), join(destination, file));
}

export function removeManagedRecord(npmRoot: string, installation: string): void {
  rmSync(recordDirectory(npmRoot, installation), { recursive: true, force: true });
}

/** An explicit reinstall of the same package version can reuse its recovered lockfile. */
export function restoreManagedRecord(npmRoot: string, installation: string, directory: string, name: string, version: string): boolean {
  const receipt = readReceipt(npmRoot, installation);
  if (!receipt || receipt.package.name !== name || receipt.package.version !== version) return false;
  const source = recordDirectory(npmRoot, installation);
  for (const file of files) copyFileSync(join(source, file), join(directory, file));
  return true;
}

export function readManagedPluginId(npmRoot: string, installation: string): string | null {
  return readReceipt(npmRoot, installation)?.pluginId ?? null;
}

/** Only a fresh startup can reclaim replaced installations and their records. Recovery points own separate copies. */
export function collectManagedInstallations(npmRoot: string, retained: ReadonlySet<string>): void {
  for (const folder of [applicationStorage.pluginInstallationsDirectory, applicationStorage.pluginInstallationRecordsDirectory]) {
    const root = join(npmRoot, folder);
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || retained.has(entry.name) || !installationId.safeParse(entry.name).success) continue;
      const directory = join(root, entry.name);
      if (existsSync(join(directory, installationFile))) rmSync(directory, { recursive: true, force: true });
    }
  }
}
