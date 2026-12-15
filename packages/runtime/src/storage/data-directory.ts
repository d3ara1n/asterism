import { homedir } from "node:os";
import { join } from "node:path";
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
 * Resolve whether the current headless runtime uses the installed or development data directory.
 * Prefers the explicit ASTERISM_PACKAGED override (set by desktop CLI launchers) and otherwise uses
 * the build-time packaged flag baked into the headless bundle.
 */
export function resolvePackagedRuntime(buildPackaged: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ASTERISM_PACKAGED === "1") return true;
  if (env.ASTERISM_PACKAGED === "0") return false;
  return buildPackaged;
}
