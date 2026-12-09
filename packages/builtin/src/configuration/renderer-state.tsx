import { useMemo } from "react";
import { LanguageModelCatalog, type LanguageModelCatalogSnapshot } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererCalls, useRendererCatalogs, useRendererConfiguration } from "@asterism-app/sdk/renderer";
import { toast } from "sonner";
import { useSettingsAction } from "@asterism-app/ui/use-settings-action";
import { BuiltinSettings, settingsMessages } from "../settings/contract";
import { UpdateParadigmConfiguration, type ConfigurationOperation, type ParadigmSnapshot } from "./contract";
import { resolveParadigmConfiguration } from "./state";

export type ConfigurationSnapshot = LanguageModelCatalogSnapshot & ParadigmSnapshot;
export type ProviderModel = LanguageModelCatalogSnapshot["languageModels"][number];
export function useSettingsConfiguration() {
  const config = useRendererConfiguration(BuiltinSettings);
  const catalogs = useRendererCatalogs();
  const models = useMemo(() => catalogs.get(LanguageModelCatalog), [catalogs]);
  const snapshot = useMemo<ConfigurationSnapshot | null>(() => config.ready && models
    ? { ...models, ...resolveParadigmConfiguration(config.value.paradigm) } : null, [config.ready, config.value.paradigm, models]);
  return { snapshot, readError: config.error ?? catalogs.error, load: config.refresh };
}
/** Each editor owns pending and feedback; the backend applies edits to the latest configuration and refreshes the snapshot before settling. */
export function useConfigurationAction(feedback: "inline" | "toast") {
  const calls = useRendererCalls(), config = useRendererConfiguration(BuiltinSettings), i18n = useI18n();
  const action = useSettingsAction(settingsMessages.saveFailed,
    feedback === "toast" ? message => toast.error(i18n.text(message)) : undefined);
  const execute = async (command: ConfigurationOperation) => {
    const result = await calls.invoke(UpdateParadigmConfiguration, command, {});
    // Keep the operation pending until the updated configuration snapshot is visible to this view.
    await config.refresh().catch(() => {});
    return result;
  };
  const run = async (command: ConfigurationOperation) => {
    const receipt = await action.run(() => execute(command));
    return receipt ? { ok: true as const, ...receipt.value } : null;
  };
  const commit = async (command: ConfigurationOperation) => {
    const receipt = await action.commit(() => execute(command));
    return receipt ? { ok: true as const, ...receipt.value } : null;
  };
  return { ...action, run, commit };
}
