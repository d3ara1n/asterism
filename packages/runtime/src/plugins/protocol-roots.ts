import { artifactRoots, rendererImportMap } from "./native-modules.ts";
import { readPluginBuild } from "./artifacts.ts";

let roots: Readonly<Record<string, string>> = {};
let publicImports: Readonly<Record<string, string>> = {};
/** Main receives only preparation's captured paths; it does not rediscover packages. */
export function capturePluginArtifactRoots(pluginBuild: string): void {
  const packages = readPluginBuild(pluginBuild);
  roots = artifactRoots(packages);
  publicImports = rendererImportMap(packages);
}
export function pluginArtifactRoot(key: string): string | undefined { return roots[key]; }
export function pluginRendererImportMap(): Readonly<Record<string, string>> { return publicImports; }
