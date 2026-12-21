import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { rendererDocument } from "@asterism-app/runtime/shared/renderer-document.ts";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { applicationBrand } from "@asterism-app/runtime/shared/application.ts";
import { coreId } from "@asterism-app/runtime/shared/core.ts";
import type { Plugin } from "vite";
import { assertRuntimeModules } from "@asterism-app/runtime/shared/runtime-modules.ts";
import { bundleRuntimeImports } from "./scripts/bundle-runtime-imports.ts";
import { runtimeHostModules } from "./scripts/runtime-host-modules.ts";

function runtimeModules(): Plugin {
  return {
    name: coreId("runtime-modules"),
    apply: "build",
    generateBundle() { assertRuntimeModules(this.getModuleIds()); },
  };
}

const hostExternalImports = new Set<string>();
const developmentNonce = randomBytes(24).toString("base64");

export default defineConfig({
  main: {
    plugins: [runtimeModules(), runtimeHostModules(hostExternalImports), bundleRuntimeImports(hostExternalImports)],
    build: {
      // Workspace source packages are compiled statically with the app; release artifacts do not read repository .ts files at runtime.
      externalizeDeps: {
        exclude: ["@asterism-app/sdk", "@asterism-app/builtin-api", "@asterism-app/builtin", "@asterism-app/ui", "@asterism-app/plugin-build", "@asterism-app/runtime", "@asterism-app/headless"],
        include: ["node-pty", "@xterm/headless", "@xterm/addon-serialize", "@vscode/ripgrep", "@napi-rs/canvas", "pdfjs-dist", "image-size"],
      },
      outDir: resolve("dist/main"),
      sourcemap: "hidden",
      rolldownOptions: {
        input: {
          index: resolve("src/main/index.ts"),
          runtime: resolve("src/runtime/index.ts"),
          "raster-worker": resolve("src/runtime/raster-worker.ts"),
          "prepare-data": resolve("src/runtime/prepare-data.ts"),
          "script-worker": resolve("packages/runtime/src/execution/script-worker.ts"),
        },
        // Package asset resolution uses the same two-level depth as src/plugins and src/runtime.
        output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js" },
      },
    },
  },
  preload: {
    plugins: [runtimeModules()],
    build: {
      outDir: resolve("dist/preload"),
      sourcemap: "hidden",
      externalizeDeps: false,
      rolldownOptions: {
        input: resolve("src/preload/index.ts"),
        output: { format: "cjs", entryFileNames: "index.cjs" },
      },
    },
  },
  renderer: {
    root: "src/renderer",
    resolve: { alias: { "@": resolve("src/renderer") } },
    // Resolve the optional KaTeX import from comark-mathml's own package, not the optimized React bundle.
    optimizeDeps: { exclude: ["comark-mathml"] },
    plugins: [
      react(), tailwindcss(), runtimeModules(),
      {
        name: "application-title",
        transformIndexHtml: {
          order: "pre",
          handler: html => html.replace("%APPLICATION_TITLE%", `${applicationBrand.en} · ${applicationBrand.zh}`),
        },
      },
      {
        name: coreId("development-csp"),
        apply: "serve",
        // Vite gives its own development scripts the same nonce as the document import map.
        config: () => ({ html: { cspNonce: developmentNonce } }),
        transformIndexHtml: { order: "post", handler: html => rendererDocument(html, developmentNonce) },
      },
    ],
    server: { host: "127.0.0.1" },
    build: { outDir: resolve("dist/renderer"), minify: true, sourcemap: "hidden", rolldownOptions: { input: resolve("src/renderer/index.html") } },
  },
});
