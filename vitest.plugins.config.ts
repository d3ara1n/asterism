import { configDefaults, defineConfig } from "vitest/config";
import configuration from "./vitest.config.ts";

export default defineConfig({
  ...configuration,
  test: {
    ...configuration.test,
    include: ["packages/runtime/src/plugins/**/*.integration.test.ts", "scripts/**/*.integration.test.ts"],
    exclude: [...configDefaults.exclude, "packages/runtime/src/plugins/npm-installation.integration.test.ts"],
  },
});
