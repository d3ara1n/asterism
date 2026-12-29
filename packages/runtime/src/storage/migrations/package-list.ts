import { join } from "node:path";
import { z } from "zod";
import { applicationStorage } from "../../shared/application.ts";
import { packageListVersion } from "../formats.ts";
import { jsonStorage } from "./engine.ts";

const managedId = z.uuid();
const listV2 = z.strictObject({
  version: z.literal(2),
  packages: z.array(z.strictObject({
    enabled: z.boolean(),
    source: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("bundled"), name: z.string() }),
      z.strictObject({ kind: z.literal("path"), path: z.string() }),
      z.strictObject({ kind: z.literal("npm"), name: z.string().min(1), version: z.string().min(1),
        installation: z.string().regex(/^[A-Za-z0-9_-]+$/u).optional() }),
    ]),
  })),
});

function migrateV2(root: string, value: unknown) {
  const npmRoot = join(root, "plugins");
  const packages = listV2.parse(value).packages.map(entry => {
    const { source } = entry;
    if (source.kind !== "npm" || managedId.safeParse(source.installation).success) return entry;
    // Only UUID installations have host-owned plans. Keep externally provisioned packages at their original roots.
    const project = source.installation ? join(npmRoot, "installations", source.installation) : npmRoot;
    return { enabled: entry.enabled, source: { kind: "path", path: join(project, "node_modules", source.name) } };
  });
  return { packages };
}

export function packageListStorage(root: string) {
  return jsonStorage({ id: "plugins", file: join(root, applicationStorage.pluginListFile), version: packageListVersion,
    migrations: { 2: value => migrateV2(root, value) } });
}
