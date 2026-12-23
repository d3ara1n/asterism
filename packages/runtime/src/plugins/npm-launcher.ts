/** Bundled pnpm runs its platform native binary directly from the unpacked `@pnpm/exe.*` package. */
export interface NpmBinaryTarget {
  readonly package: string;
  readonly entry: string;
}

/** Candidate `@pnpm/exe.*` packages for a platform/arch in preference order. */
export function npmBinaryCandidates(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  linuxLibc: "glibc" | "musl" | null = detectLinuxLibc(platform),
): readonly NpmBinaryTarget[] {
  if (platform === "win32" && (arch === "x64" || arch === "arm64")) {
    return [{ package: `@pnpm/exe.win32-${arch}`, entry: "pnpm.exe" }];
  }
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) {
    return [{ package: `@pnpm/exe.darwin-${arch}`, entry: "pnpm" }];
  }
  if (platform === "linux" && (arch === "x64" || arch === "arm64")) {
    const glibc = { package: `@pnpm/exe.linux-${arch}`, entry: "pnpm" };
    const musl = { package: `@pnpm/exe.linux-${arch}-musl`, entry: "pnpm" };
    return linuxLibc === "musl" ? [musl, glibc] : [glibc, musl];
  }
  return [];
}

export function detectLinuxLibc(platform: NodeJS.Platform): "glibc" | "musl" | null {
  if (platform !== "linux") return null;
  try {
    const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined;
    return report?.header?.glibcVersionRuntime ? "glibc" : "musl";
  } catch {
    return null;
  }
}
