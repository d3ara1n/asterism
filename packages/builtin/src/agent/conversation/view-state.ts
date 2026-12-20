import type { RendererViewStateEntry } from "@asterism-app/sdk/renderer";

/** Per-item choices survive history window eviction and card remounts. */
export class TimelineViewState {
  private entries = new Map<string, RendererViewStateEntry>();
  openProcesses: ReadonlySet<string> = new Set();
  entry(key: string): RendererViewStateEntry {
    let entry = this.entries.get(key);
    if (!entry) this.entries.set(key, entry = new Map());
    return entry;
  }
}

/** View-state key: built-in contributions use the plugin ID as a prefix. */
export const viewStateKeys = {
  disclosure: "asterism.builtin/disclosure",
  toolDetails: "asterism.builtin/tool-details",
} as const;
