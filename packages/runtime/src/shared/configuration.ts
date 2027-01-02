import {
  mcpSettingsSchema, shellSettingsSchema, modelExpressionSchema, parseModelExpression, thinkingSchema, type ThinkingLevel,
  thinkingLevels, modelCostSchema, uiTextSchema, modelMediaModalities, modelInputModalitiesSchema,
  languageModelCompactionSchema, languageModelTransportSchema, languageModelProviderFixedFields, languageModelProtocolIds, oauthProviderIdSchema, providerUsageIdSchema, usageProviderInfoSchema, languageModelProviderPresetSchema, providerIconIdSchema,
} from "@asterism-app/sdk/contracts";
export { modelExpressionSchema, parseModelExpression, formatModelExpression, modelReference, thinkingSchema, type ModelExpression, type ThinkingLevel } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { messagingConnectionSchema, messagingConnectionInfoSchema, messagingProviderTypeSchema, webProviderStateSchema, webProviderTypeSchema } from "@asterism-app/sdk/contracts";
import { modelCompatibilitySchema } from "./model-compatibility.ts";

const id = z.string().min(1).max(160);
const name = z.string().trim().min(1).max(160);
/** Provider ID: an editable readable slug shared by code and users, without `/` or whitespace. */
export const modelProviderIdSchema = z.string().trim().min(1).max(160).regex(/^[^/\s]+$/u, "ModelProvider IDs cannot contain '/' or whitespace.");
/** Server model ID: a globally recognized model name allowing `/` but no whitespace. */
const serverModelId = z.string().trim().min(1).max(160).regex(/^\S+$/u, "Model IDs cannot contain whitespace.");
export const protocolSchema = z.enum(languageModelProtocolIds);
/** Fixed authentication excludes credentials. Fixed compatibility and compaction also constrain model editing. */
export const modelProviderFixedFieldSchema = z.enum(languageModelProviderFixedFields);
export type ModelProviderFixedField = z.infer<typeof modelProviderFixedFieldSchema>;
const endpoint = z.string().trim().url().pipe(z.string().refine(value => {
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
}, "Use an HTTP(S) base URL without credentials, query, or fragment."));
export const modelProviderInputSchema = z.strictObject({
  id: modelProviderIdSchema, name, protocol: protocolSchema, baseUrl: endpoint, enabled: z.boolean(), auth: z.enum(["api_key", "none", "oauth"]), oauthProvider: oauthProviderIdSchema.optional(),
  compatibility: modelCompatibilitySchema,
  transport: languageModelTransportSchema,
  compaction: languageModelCompactionSchema,
  iconId: providerIconIdSchema.optional(),
  usage: providerUsageIdSchema.nullable().optional(),
  fixedFields: z.array(modelProviderFixedFieldSchema).refine(fields => new Set(fields).size === fields.length,
    "Fixed fields must be unique.").optional(),
});
export const webProviderSchema = webProviderStateSchema;
export const messagingConfigurationSchema = messagingConnectionSchema.extend({ runtime: messagingConnectionInfoSchema });
export type MessagingConfiguration = z.infer<typeof messagingConfigurationSchema>;
export type WebProviderConfiguration = z.infer<typeof webProviderSchema>;
/**
 * Saved connection with its API key, a literal value or `!` command; empty when no key is saved.
 * Runtime consumers receive the connection without the key and read the resolved credential separately.
 */
export const modelProviderSchema = modelProviderInputSchema.extend({ apiKey: z.string().trim() });
const modelOAuthStateSchema = z.enum(["connected", "disconnected", "reauthorize"]);
export type ModelOAuthState = z.infer<typeof modelOAuthStateSchema>;
const modelProviderViewSchema = modelProviderSchema.extend({ oauthState: modelOAuthStateSchema.optional() });
export const modelOAuthProviderNames = { chatgpt: "ChatGPT", huggingface: "Hugging Face", xai: "xAI" } satisfies Record<z.infer<typeof oauthProviderIdSchema>, string>;
export const modelOAuthProviderFlows = { chatgpt: "callback", huggingface: "callback", xai: "device" } as const satisfies Record<z.infer<typeof oauthProviderIdSchema>, "callback" | "device">;
export const modelOAuthProviderOptions = Object.entries(modelOAuthProviderNames).map(([id, label]) => ({
  value: oauthProviderIdSchema.parse(id), label,
}));
/** API-key authentication requires a key; other authentication methods carry none. */
export function modelProviderComplete(provider: Pick<ModelProvider, "auth" | "apiKey">): boolean {
  return provider.auth !== "api_key" || provider.apiKey.trim() !== "";
}
export const modelInputSchema = z.strictObject({
  providerId: modelProviderIdSchema, name, modelId: serverModelId, enabled: z.boolean(),
  contextWindow: z.number().int().positive().nullable(),
  cost: modelCostSchema.nullable().default(null),
  // Missing input modalities on existing models declare no native media.
  capabilities: z.strictObject({ reasoning: z.boolean(), tools: z.boolean(), thinkingLevels: z.array(thinkingSchema), inputModalities: modelInputModalitiesSchema.optional() }),
  generation: z.strictObject({
    temperature: z.number().nullable(), topP: z.number().nullable(),
    maxOutputTokens: z.number().int().positive().nullable(),
  }),
  compatibility: modelCompatibilitySchema,
  compaction: languageModelCompactionSchema.optional(),
});
export const modelSchema = modelInputSchema;
export const testErrorSchema = z.enum(["configuration", "credential", "authentication", "model_unavailable", "rate_limit", "network", "timeout", "protocol", "server", "cancelled"]);
export const connectionTestSchema = z.strictObject({
  id, providerId: modelProviderIdSchema, model: modelExpressionSchema,
  state: z.enum(["running", "succeeded", "failed", "cancelled"]), startedAt: z.string(),
  durationMs: z.number().nonnegative().nullable(), error: testErrorSchema.nullable(), message: z.string().nullable(),
});
/** Discovery saves only explicitly declared endpoint data; missing fields do not mean unsupported. */
export const discoveredModelSchema = z.strictObject({
  modelId: serverModelId, name,
  contextWindow: z.number().int().positive().optional(),
  reasoning: z.boolean().optional(),
  thinkingLevels: z.array(thinkingSchema).optional(),
});
export const modelDiscoverySchema = z.strictObject({
  id, providerId: modelProviderIdSchema,
  state: z.enum(["running", "succeeded", "failed", "cancelled"]),
  models: z.array(discoveredModelSchema),
  error: z.enum(["configuration", "credential", "authentication", "unsupported", "rate_limit", "network", "timeout", "protocol", "server", "cancelled"]).nullable(),
});
export type DiscoveredModel = z.infer<typeof discoveredModelSchema>;
export type ModelDiscovery = z.infer<typeof modelDiscoverySchema>;
/** Manual creation and discovery additions share initial values; override defaults only with known data. */
export function createModelInput(providerId: string, model: DiscoveredModel): z.infer<typeof modelInputSchema> {
  return {
    providerId, modelId: model.modelId, name: model.name, enabled: true,
    contextWindow: model.contextWindow ?? null, cost: null, compatibility: [],
    capabilities: { reasoning: model.reasoning ?? true, tools: true, thinkingLevels: model.thinkingLevels ?? [...thinkingLevels] },
    generation: { temperature: null, topP: null, maxOutputTokens: null },
  };
}
export const sessionEntrySelectionSchema = z.string().min(1);
export const sessionLifecycleDays = [7, 15, 30, 90] as const;
export const sessionLifecycleDaysSchema = z.union([...sessionLifecycleDays.map(days => z.literal(days)), z.null()]);
export const sessionLifecycleSchema = z.strictObject({
  retentionDays: sessionLifecycleDaysSchema,
  sleepDays: sessionLifecycleDaysSchema,
  archiveDays: sessionLifecycleDaysSchema,
});
export type SessionLifecycle = z.infer<typeof sessionLifecycleSchema>;
export const defaultSessionLifecycle: SessionLifecycle = { retentionDays: 30, sleepDays: 7, archiveDays: null };
/** Monthly spending target in USD for usage statistics; null shows no target. */
export const usageBudgetSchema = z.number().positive().max(1_000_000_000).nullable();
export const configurationSnapshotSchema = z.strictObject({
  mcp: mcpSettingsSchema,
  shell: shellSettingsSchema,
  sessionEntry: sessionEntrySelectionSchema.nullable(),
  sessionLifecycle: sessionLifecycleSchema,
  showUsage: z.boolean(),
  usageBudget: usageBudgetSchema,
  messagingConnections: z.array(messagingConfigurationSchema),
  messagingProviderTypes: z.array(messagingProviderTypeSchema),
  webProviders: z.array(webProviderSchema),
  webProviderTypes: z.array(webProviderTypeSchema),
  languageModelProviders: z.array(modelProviderViewSchema), languageModels: z.array(modelSchema),
  tests: z.array(connectionTestSchema), discoveries: z.array(modelDiscoverySchema),
  languageModelProviderPresets: z.array(languageModelProviderPresetSchema).optional(),
  usageProviders: z.array(usageProviderInfoSchema).optional(),
});
export const configurationCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("messaging.save"), id: z.string().min(1).nullable(),
    value: messagingConnectionSchema.omit({ id: true }) }),
  z.strictObject({ type: z.literal("messaging.restart"), id: z.string().min(1) }),
  z.strictObject({ type: z.literal("shell.set"), value: shellSettingsSchema }),
  z.strictObject({ type: z.literal("webProvider.save"), id: z.string().trim().min(1), enabled: z.boolean(),
    settings: z.record(z.string(), z.string()) }),
  z.strictObject({ type: z.literal("webProvider.reorder"), ids: z.array(z.string().min(1)) }),
  z.strictObject({ type: z.literal("read") }),
  z.strictObject({ type: z.literal("sessionEntry.set"), value: sessionEntrySelectionSchema }),
  z.strictObject({ type: z.literal("sessionLifecycle.set"), value: sessionLifecycleSchema }),
  z.strictObject({ type: z.literal("showUsage.set"), value: z.boolean() }),
  z.strictObject({ type: z.literal("usageBudget.set"), value: usageBudgetSchema }),
  // Save targets the current ID; a different ID in value means rename.
  z.strictObject({ type: z.literal("languageModelProvider.save"), id: modelProviderIdSchema.nullable(), value: modelProviderSchema, authorization: z.uuid().nullable().optional() }),
  z.strictObject({ type: z.literal("languageModelProvider.oauth.start"), provider: oauthProviderIdSchema, id: z.uuid(), connectionId: modelProviderIdSchema.nullable() }),
  z.strictObject({ type: z.literal("languageModelProvider.oauth.finish"), id: z.uuid() }),
  z.strictObject({ type: z.literal("languageModelProvider.oauth.retry"), id: z.uuid() }),
  z.strictObject({ type: z.literal("languageModelProvider.oauth.cancel"), id: z.uuid() }),
  z.strictObject({ type: z.literal("languageModel.save"), id: modelExpressionSchema.nullable(), value: modelInputSchema }),
  z.strictObject({ type: z.literal("remove"), kind: z.enum(["languageModelProvider", "webProvider", "messaging", "languageModel"]), id: z.string().min(1).max(321) }),
  z.strictObject({ type: z.literal("languageModel.test.start"), model: modelExpressionSchema }),
  z.strictObject({ type: z.literal("languageModel.test.cancel"), id }),
  z.strictObject({ type: z.literal("languageModel.discovery.start"), providerId: modelProviderIdSchema }),
  z.strictObject({ type: z.literal("languageModel.discovery.cancel"), id }),
  z.strictObject({ type: z.literal("languageModel.discovery.add"), id, modelIds: z.array(serverModelId).min(1) }),
  z.strictObject({ type: z.literal("languageModel.parameters"), modelId: serverModelId }),
]);
export const modelParametersSchema = z.strictObject({
  contextWindow: modelInputSchema.shape.contextWindow.unwrap().optional(),
  cost: modelCostSchema.optional(),
  capabilities: modelInputSchema.shape.capabilities.partial(),
  generation: modelInputSchema.shape.generation.pick({ maxOutputTokens: true }).partial(),
});
export type ModelParameters = z.infer<typeof modelParametersSchema>;
/** Catalog fields fill the draft like manual edits; absent fields retain the user's values. */
export function applyModelParameters(draft: ProviderModel, parameters: ModelParameters): ProviderModel {
  return {
    ...draft, ...parameters,
    capabilities: { ...draft.capabilities, ...parameters.capabilities },
    generation: { ...draft.generation, ...parameters.generation },
  };
}
export const modelParameterFields = ["contextWindow", "maxOutputTokens", "reasoning", "tools", "thinkingLevels", "inputModalities", "cost"] as const;
export type ModelParameterField = typeof modelParameterFields[number];
export const catalogInputModalities = ["text", ...modelMediaModalities] as const;
/** The catalog model whose parameters were applied, identified by its catalog ID rather than the user's server model ID. */
export const catalogModelInfoSchema = z.strictObject({
  id: z.string(), name: z.string(), releaseDate: z.string().optional(),
  inputModalities: z.array(z.enum(catalogInputModalities)), openWeights: z.boolean().optional(),
});
export type CatalogModelInfo = z.infer<typeof catalogModelInfoSchema>;
export const modelParameterUpdateSchema = z.strictObject({
  parameters: modelParametersSchema,
  model: catalogModelInfoSchema,
  unfilled: z.array(z.enum(modelParameterFields)),
});
export type ModelParameterUpdate = z.infer<typeof modelParameterUpdateSchema>;
export const configurationErrorSchema = z.strictObject({
  code: z.enum(["invalid_request", "not_found", "conflict", "unavailable", "internal"]), message: z.string(), display: uiTextSchema.optional(),
});
const authorizationPromptSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("callback"), url: z.url(), expiresAt: z.number().positive() }),
  z.strictObject({ kind: z.literal("device"), url: z.url(), verificationUrl: z.url(), userCode: z.string().min(1), expiresAt: z.number().positive() }),
  z.strictObject({ kind: z.literal("retry") }),
]);
export type ModelAuthorizationPrompt = z.infer<typeof authorizationPromptSchema>;
export const configurationResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), snapshot: configurationSnapshotSchema, savedId: z.string().max(321).nullable(), parameterUpdate: modelParameterUpdateSchema.optional(),
    authorizationPrompt: authorizationPromptSchema.optional() }),
  z.strictObject({ ok: z.literal(false), error: configurationErrorSchema }),
]);
export type ModelProvider = z.infer<typeof modelProviderSchema>;
export type ModelProviderInput = z.infer<typeof modelProviderInputSchema>;
/** Connections without editing rules remain freely configurable; do not infer sources from names, endpoints, or catalogs. */
export function canEditModelProviderField(provider: Pick<ModelProviderInput, "fixedFields">, field: ModelProviderFixedField): boolean {
  return !provider.fixedFields?.includes(field);
}
/** A fixed adapter remains bound to the connection even when the active credential is an API key. */
export function boundModelOAuthProvider(provider: Pick<ModelProviderInput, "fixedFields" | "oauthProvider">) {
  return canEditModelProviderField(provider, "oauthProvider") ? undefined : provider.oauthProvider;
}
export type ProviderModel = z.infer<typeof modelSchema>;
export type ConfigurationSnapshot = z.infer<typeof configurationSnapshotSchema>;
export type ConfigurationCommand = z.infer<typeof configurationCommandSchema>;
export type ConfigurationResult = z.infer<typeof configurationResultSchema>;
export type ConnectionTest = z.infer<typeof connectionTestSchema>;
export type TestError = z.infer<typeof testErrorSchema>;
export interface ConfigurationBridge {
  execute(command: ConfigurationCommand): Promise<ConfigurationResult>;
  onChanged(listener: () => void): () => void;
}

type ModelConfiguration = Pick<ConfigurationSnapshot, "languageModelProviders" | "languageModels">;

/** Project the effective connection settings without materializing inherited values in edit drafts. */
export function catalogLanguageModels(snapshot: ModelConfiguration, scope: "all" | "enabled") {
  const providers = new Map(snapshot.languageModelProviders.map(provider => [provider.id, provider]));
  return snapshot.languageModels.flatMap(model => {
    const provider = providers.get(model.providerId);
    if (!provider || (scope === "enabled" && (!provider.enabled || !model.enabled))) return [];
    return [{ ...model, protocol: provider.protocol, compaction: model.compaction ?? provider.compaction }];
  });
}

/** Selectors and execution share this existence/enabled check without maintaining configuration references or cascaded state. */
export function resolveLanguageModel(snapshot: ModelConfiguration, reference: string | null): { model: ProviderModel; provider: ModelProvider } | null {
  const expression = reference === null ? null : parseModelExpression(reference);
  if (!expression) return null;
  const model = snapshot.languageModels.find(item => item.providerId === expression.provider && item.modelId === expression.model);
  if (!model?.enabled) return null;
  const provider = snapshot.languageModelProviders.find(item => item.id === model.providerId);
  return provider?.enabled ? { model, provider } : null;
}

export { availableThinkingLevels } from "@asterism-app/sdk/contracts";
