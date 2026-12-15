/** Directory under packages/ holding a bundled public package's manifest and manuals. */
export function publicPackageFolder(name: string): string {
  return name.split("/").at(-1)!;
}

/** Source and installed locations of the application's manual topics. */
export const applicationManualLayout = [
  { path: "app", from: "docs/manual", to: "docs/manual" },
  { path: "plugin-build", from: "packages/plugin-build/docs", to: "packages/plugin-build/docs" },
  ...["docs", "examples"].map(path => ({
    path: `sdk/${path}`, from: `packages/sdk/${path}`, to: `node_modules/@asterism-app/sdk/${path}`,
  })),
];
