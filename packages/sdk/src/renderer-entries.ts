import { createContext, useContext } from "react";
import type { EntryContract, PluginEntries } from "./entries.ts";
import type { RendererContentInput } from "./renderer-content.ts";

export interface RendererEntries extends PluginEntries<RendererContentInput> {
  input(contract: EntryContract): RendererContentInput;
}

const Entries = createContext<RendererEntries | null>(null);
export const RendererEntriesProvider = Entries.Provider;

/** Invoke a registered backend entry contract from renderer surfaces. */
export function useRendererEntries(): RendererEntries {
  const entries = useContext(Entries);
  if (!entries) throw new Error("Renderer entries must be provided by the host.");
  return entries;
}
