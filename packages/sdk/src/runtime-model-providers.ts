import type { ModelCredential, LanguageModelCompaction, LanguageModelProviderConnection, LanguageModelProviderPreset } from "./model-provider.ts";

export interface LanguageModelProviderServices {
  presets(): readonly LanguageModelProviderPreset[];
  list(): readonly LanguageModelProviderInfo[];
  get(id: string): LanguageModelProviderInfo | null;
  /** Backend only; reads the connection's current credentials, including an explicit none variant for unauthenticated connections. */
  credential(id: string, options?: { signal?: AbortSignal }): Promise<ModelCredential>;
  /** Connection or preset catalog changes; returns an unsubscribe function and unsubscribes automatically when the plugin closes. */
  subscribe(listener: () => void): () => void;
}
export interface LanguageModelProviderInfo extends LanguageModelProviderConnection {
  id: string;
  name: string;
  enabled: boolean;
  compaction: LanguageModelCompaction;
}
