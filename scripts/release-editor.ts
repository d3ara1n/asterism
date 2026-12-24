import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ReleaseInput } from "./release-commits.ts";
import { editorialRange, readMaterials } from "./release-materials.ts";
import { planPackages, type PackageInput } from "./release-packages.ts";
import { planRelease } from "./release-version.ts";

const [action, argument, output] = process.argv.slice(2);
if (action !== "plan" && action !== "check" && action !== "stage") throw new Error("Expected plan, check or stage.");
const inputFile = action === "stage" ? argument : ".local/release/editor-input.json";
if (action !== "stage") {
  execFileSync(process.execPath, ["scripts/collect-release.ts", argument ? "release" : "prerelease", argument ?? "", inputFile],
    { stdio: "inherit" });
}
const input: ReleaseInput & { packages: PackageInput[] } = JSON.parse(readFileSync(inputFile, "utf8"));
const plan = planRelease(input);
if (!plan) {
  if (action !== "plan") throw new Error("No new releasable changes.");
} else {
  console.log(`releases/${plan.version}/whats-new.json`);
  console.log(JSON.stringify(editorialRange(input), null, 2));
  if (action !== "stage") {
    for (const pkg of planPackages(input.packages, input.commits, input.mode))
      console.log(`${pkg.name}@${pkg.version}${pkg.publish ? " (publish)" : ""}`);
  }
  if (action !== "plan") {
    const { asset, cover } = readMaterials(input, plan);
    const directory = output ?? `.local/release/${plan.version}`;
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "whats-new.json"), `${JSON.stringify(asset, null, 2)}\n`);
    if (cover) writeFileSync(join(directory, "cover.webp"), cover);
    console.log(`Prepared What's New for ${asset.version} in ${directory}.`);
  }
}
