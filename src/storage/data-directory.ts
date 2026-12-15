import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { applicationDataDirectory } from "../shared/application.ts";

/** Resolve the OS-native application data parent directory matching Electron's app.getPath("appData"). */
export function platformAppDataDirectory(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  if (platform === "darwin") return join(home, "Library", "Application Support");
  if (platform === "win32") return env.APPDATA || join(home, "AppData", "Roaming");
  return env.XDG_CONFIG_HOME || join(home, ".config");
}

/** Resolve the default Asterism data root for either installed or development builds. */
export function defaultApplicationDataRoot(
  isPackaged: boolean,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  return join(platformAppDataDirectory(platform, env, home), applicationDataDirectory(isPackaged));
}

/**
 * Determine whether the current Node runtime represents an installed build rather than a source checkout.
 * Desktop CLI dispatch and wrapper scripts pass ASTERISM_PACKAGED explicitly; standalone packages check their package manifest.
 */
export function detectPackagedRuntime(scriptPath: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ASTERISM_PACKAGED === "1") return true;
  if (env.ASTERISM_PACKAGED === "0") return false;
  const normalized = resolve(scriptPath).replaceAll("\\", "/");
  if (normalized.includes("/app.asar/") || normalized.includes("/app.asar.unpacked/")) return true;
  let dir = dirname(resolve(scriptPath));
  for (let depth = 0; depth < 6; depth++) {
    const pkgPath = join(dir, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; private?: boolean };
        if (pkg.name === "asterism" && pkg.private === true) return false;
        return true;
      } catch {
        return true;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return true;
}
