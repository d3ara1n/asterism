import { resolve } from "node:path";
import type { PluginModule } from "@asterism-app/sdk/runtime";
import { ApplicationService } from "@asterism-app/runtime/runtime/service.ts";
import builtin from "./runtime.ts";
import storage from "./storage.ts";
import { UpdateParadigmConfiguration, type ConfigurationOperation } from "./configuration/contract.ts";

/** Tests opt into the bundled paradigm through ordinary plugin definitions and storage declarations. */
export class BuiltinApplicationService extends ApplicationService {
  constructor(root: string, options: NonNullable<ConstructorParameters<typeof ApplicationService>[1]> = {}, ...modules: PluginModule[]) {
    super(root, {
      ...options,
      plugins: [{ ...builtin, modules: [...builtin.modules, ...modules] }, ...options.plugins ?? []],
      packageRoots: new Map([[builtin.namespace.id, resolve(import.meta.dirname, "..")], ...options.packageRoots ?? []]),
      preparedStorage: {
        declarations: new Map([[builtin.namespace.id, storage], ...options.preparedStorage?.declarations ?? []]),
        failures: options.preparedStorage?.failures ?? new Map(),
      },
    });
  }
}
export function configureBuiltin(service: ApplicationService, input: ConfigurationOperation) {
  return service.sessions.calls.invoke(UpdateParadigmConfiguration.id, input, {}, null);
}
