import { join } from "node:path";
import { applicationStorage } from "../../shared/application.ts";
import { configurationVersion } from "../formats.ts";
import { jsonStorage } from "./engine.ts";
import { migrateConfiguration13 } from "./credentials.ts";

/**
 * v12 web providers held one API key reference; v13 stores provider settings and secret references by setting key,
 * and adds messaging connections.
 */
function migrateConfiguration12(value: unknown): unknown {
  const document = value as { webProviders?: { id: string; enabled: boolean; credentialRef: string | null }[] };
  return { ...document, messagingConnections: [], webProviders: (document.webProviders ?? []).map(({ credentialRef, ...provider }) => ({
    ...provider, settings: {}, secretRefs: credentialRef ? { apiKey: credentialRef } : {},
  })) };
}
/** v20 stored prompt placement as a tag at either compatibility layer. */
function migrateConfiguration20(value: unknown): unknown {
  type Layer = { compatibility?: { id: string }[] };
  const document = value as { languageModelProviders: Layer[]; languageModels: Layer[] };
  const migrate = (layer: Layer) => layer.compatibility ? { ...layer, compatibility: layer.compatibility.map(entry =>
    entry.id === "systemMessageInMessages" ? { ...entry, value: { role: "developer" } } : entry) } : layer;
  return { ...document, languageModelProviders: document.languageModelProviders.map(migrate), languageModels: document.languageModels.map(migrate) };
}
/** v21 stored OpenCode session header as a tag; v22 generalizes it to an affinityHeader option pack. */
function migrateConfiguration21(value: unknown): unknown {
  type Layer = { compatibility?: { id: string }[] };
  const document = value as { languageModelProviders: Layer[]; languageModels: Layer[] };
  const migrate = (layer: Layer) => layer.compatibility ? { ...layer, compatibility: layer.compatibility.map(entry =>
    entry.id === "opencodeSession" ? { id: "affinityHeader", value: { header: "x-opencode-session" } } : entry) } : layer;
  return { ...document, languageModelProviders: document.languageModelProviders.map(migrate), languageModels: document.languageModels.map(migrate) };
}
/** Append conversions for released formats here; business reads and writes always consume the current document. */
export function configurationStorage(root: string, decrypt?: (ciphertext: string) => Promise<string>) {
  return jsonStorage({ id: "configuration", file: join(root, applicationStorage.configurationFile), version: configurationVersion,
    migrations: { 12: migrateConfiguration12, 13: value => migrateConfiguration13(root, value, decrypt),
      14: value => ({ ...(value as object), sessionLifecycle: { retentionDays: 30, sleepDays: 7 } }),
      15: value => ({ ...(value as object), showUsage: true }),
      16: value => ({ ...(value as object), usageBudget: null }),
      17: value => {
        const { modelProviders, models, ...document } = value as { modelProviders: unknown; models: unknown };
        return { ...document, languageModelProviders: modelProviders, languageModels: models };
      },
      18: value => {
        const document = value as { sessionLifecycle: object };
        return { ...document, sessionLifecycle: { ...document.sessionLifecycle, archiveDays: null } };
      },
      19: value => {
        const document = value as { languageModelProviders: { usage?: string | null }[] };
        return { ...document, languageModelProviders: document.languageModelProviders.map(provider =>
          provider.usage === "kimi-plan-cn" ? { ...provider, usage: "kimi-plan" } : provider) };
      },
      20: migrateConfiguration20,
      21: migrateConfiguration21,
      22: value => ({ ...(value as object), disabledSkills: [] }),
      23: value => {
        const document = value as { sessionEntry?: { pluginId: string; entryId: string } | null };
        const selected = document.sessionEntry;
        return { ...document, sessionEntry: selected ? `${selected.pluginId}/${selected.entryId}` : null };
      },
      24: value => {
        const document = value as { languageModelProviders: object[] };
        return { ...document, languageModelProviders: document.languageModelProviders.map(provider => ({ ...provider, compaction: "summary" })) };
      },
      25: value => {
        // Preserve the existing HTTP route and follow the stored protocol lock, not the current preset catalog.
        const document = value as { languageModelProviders: { fixedFields?: string[] }[] };
        return { ...document, languageModelProviders: document.languageModelProviders.map(provider => ({
          ...provider, transport: "http",
          ...(provider.fixedFields?.includes("protocol") && { fixedFields: [...provider.fixedFields, "transport"] }),
        })) };
      } } });
}
