import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { runtimeImportsFile } from "./bundle-runtime-imports.ts";
import { artifactDirectory } from "@asterism-app/plugin-build/artifact";

/** Ship the package manifest, its completed artifact directory, manuals, files, and catalogs; sources stay behind. */
export function pluginDistributionFiles(packageRoot: string): string[] {
  const metadata = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
  const declaredFiles = (metadata.files as string[] | undefined ?? []).map(entry => {
    if (entry.includes("*") || entry.startsWith("!")) return entry;
    const normalized = entry.replace(/\/+$/, "");
    if (!normalized) return entry;
    const stat = statSync(resolve(packageRoot, normalized), { throwIfNoEntry: false });
    return stat?.isDirectory() ? `${normalized}/**` : normalized;
  });
  return ["package.json", `${artifactDirectory}/**`,
    ...(metadata.asterism.manual ?? []).map((path: string) => `${path}/**`),
    ...declaredFiles,
    ...Object.values(metadata.asterism.i18n?.catalogs ?? {}) as string[], "!**/*.map", `!**/${runtimeImportsFile}`];
}
