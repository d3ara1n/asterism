import type { PluginResourceStateStorageDeclaration } from "@asterism-app/sdk/runtime";
import { z } from "zod";

const noteResource = "asterism.builtin/note";
const legacyContent = "asterism.builtin/note.content";
const textObjectSchema = z.strictObject({ text: z.string() });

/** Move legacy mutable note.content into note creation state and remove note.content from sessions and templates. */
export const noteStorage: PluginResourceStateStorageDeclaration = {
  kind: "resource-state",
  id: "note",
  resource: noteResource,
  contracts: [legacyContent],
  version: 2,
  migrations: {
    1({ data, current }) {
      const legacy = current.find(entry => entry.contract === legacyContent);
      if (legacy) return { data: { text: textObjectSchema.parse(legacy.data).text }, current: [] };
      const existing = textObjectSchema.safeParse(data);
      return { data: { text: existing.success ? existing.data.text : "" }, current: [] };
    },
  },
};
