import { resolve } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { testSourceGlob } from "@asterism-app/runtime/shared/runtime-modules.ts";
import { runtimeHostModules } from "./scripts/runtime-host-modules.ts";

export default defineConfig({
  plugins: [runtimeHostModules()],
  resolve: {
    alias: {
      "@asterism-app/sdk/ui": resolve("src/renderer/shared/sdk-ui.tsx"),
    },
  },
  // Shares automatic JSX runtime with renderer builds; tests check view dispatch only without mounting GUI.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["src", "packages", "scripts"].map(directory => `${directory}/${testSourceGlob}`),
    exclude: [...configDefaults.exclude, "**/*.integration.test.*"],
  },
});
