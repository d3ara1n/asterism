import { chmodSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { assertRuntimeModules } from "@asterism-app/runtime/shared/runtime-modules.ts";
import { bundleRuntimeImports } from "../../scripts/bundle-runtime-imports.ts";
import { runtimeHostModules } from "../../scripts/runtime-host-modules.ts";

const here = import.meta.dirname;
const outDir = process.env.ASTERISM_HEADLESS_OUT_DIR
  ? resolve(process.env.ASTERISM_HEADLESS_OUT_DIR)
  : resolve(here, "dist");
const runtimePkg = JSON.parse(readFileSync(resolve(here, "../runtime/package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};

const forbiddenPatterns = [
  /^electron(?:\/|$)/u,
  /^react(?:-dom|-intl)?(?:\/|$)/u,
  /^@sentry\/electron(?:\/|$)/u,
  /^@asterism-app\/ui(?:\/|$)/u,
  /^@radix-ui\//u,
  /^electron-(?:store|updater)(?:\/|$)/u,
];

const externalPackages = new Set([
  ...Object.keys(runtimePkg.dependencies ?? {}).filter(name => !name.startsWith("@asterism-app/")),
  "@vscode/ripgrep",
]);

function isExternalImport(id: string): boolean {
  if (id.startsWith("node:") || isBuiltin(id)) return true;
  if (id.startsWith(".") || id.startsWith("/") || id.startsWith("\0") || id.startsWith("virtual:")) return false;
  if (id.startsWith("@asterism-app/")) return false;
  const pkg = id.startsWith("@") ? id.split("/").slice(0, 2).join("/") : id.split("/")[0]!;
  return externalPackages.has(pkg);
}

function assertPureNodeGraph(extraImports: ReadonlySet<string>): Plugin {
  return {
    name: "asterism-assert-pure-node",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        assertRuntimeModules(this.getModuleIds());
        const checked = new Set(extraImports);
        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          for (const spec of [...output.imports, ...output.dynamicImports]) {
            if (!Object.hasOwn(bundle, spec) && !isBuiltin(spec)) checked.add(spec);
          }
        }
        for (const spec of checked) {
          if (forbiddenPatterns.some(pattern => pattern.test(spec))) {
            throw new Error(`Forbidden GUI/Electron dependency "${spec}" leaked into @asterism-app/headless bundle.`);
          }
        }
      },
    },
    closeBundle() {
      try { chmodSync(join(outDir, "headless.js"), 0o755); } catch { /* Best effort on Windows. */ }
    },
  };
}

const hostExternalImports = new Set<string>();

export default defineConfig({
  define: {
    __ASTERISM_PACKAGED__: JSON.stringify(process.env.ASTERISM_BUILD_PACKAGED === "1"),
  },
  plugins: [
    runtimeHostModules(hostExternalImports),
    bundleRuntimeImports(hostExternalImports),
    assertPureNodeGraph(hostExternalImports),
  ],
  build: {
    target: "node22",
    ssr: true,
    outDir,
    emptyOutDir: true,
    sourcemap: "hidden",
    rolldownOptions: {
      input: {
        headless: resolve(here, "src/index.ts"),
        "script-worker": resolve(here, "../runtime/src/execution/script-worker.ts"),
      },
      external: isExternalImport,
      output: {
        format: "es",
        entryFileNames: "[name].js",
        chunkFileNames: "[name]-[hash].js",
        banner: chunk => (chunk.name === "headless" ? "#!/usr/bin/env node\n" : ""),
      },
    },
  },
});
