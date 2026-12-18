import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { helperExecutable } from "../packages/runtime/src/shared/application.ts";

const directory = join(import.meta.dirname, "../native/helper");
const output = join(directory, "dist", helperExecutable(process.platform));
mkdirSync(join(directory, "dist"), { recursive: true });
const options = { cwd: directory, stdio: "inherit" } as const;
if (process.platform === "win32") {
  const args = ["/nologo", "/std:c11", "/O2", "/W4", "/utf-8", "/Fodist\\", `/Fedist\\${helperExecutable(process.platform)}`, "main.c", "windows.c"];
  if (process.env.VCToolsInstallDir) execFileSync("cl.exe", args, options);
  else {
    const vswhere = join(process.env["ProgramFiles(x86)"]!, "Microsoft Visual Studio/Installer/vswhere.exe");
    const root = execFileSync(vswhere, ["-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
      "-property", "installationPath"], { encoding: "utf8" }).trim();
    if (!root) throw new Error("Asterism Helper requires Visual Studio C++ Build Tools.");
    const setup = join(root, "VC/Auxiliary/Build/vcvars64.bat");
    const build = spawnSync("cmd.exe", ["/d", "/s", "/c", `"call "${setup}" && cl.exe ${args.join(" ")}"`],
      { ...options, windowsVerbatimArguments: true });
    if (build.error) throw build.error;
    if (build.status !== 0) throw new Error("MSVC failed to build Asterism Helper.");
  }
} else {
  const darwin = process.platform === "darwin";
  execFileSync(process.env.CC ?? "cc", ["-std=c11", "-Wall", "-Wextra", "-O2", "main.c", "posix.c",
    ...(darwin ? ["darwin.c", "-lbsm", "-framework", "Security", "-framework", "CoreFoundation"] : ["linux.c"]), "-o", output], options);
  if (darwin) execFileSync("codesign", ["--force", "--sign", "-", "--options", "runtime", output], options);
}
