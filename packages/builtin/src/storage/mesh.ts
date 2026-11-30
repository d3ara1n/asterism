import type { PluginCurrentDataStorageDeclaration } from "@asterism-app/sdk/runtime";
import { z } from "zod";

const stateV1 = z.strictObject({ channelId: z.string().min(1), profiles: z.record(z.string(), z.string()) });
const legacy = "asterism.builtin/mesh.state", selection = "asterism.builtin/mesh.selection", profiles = "asterism.builtin/mesh.profiles";

export const meshStorage: PluginCurrentDataStorageDeclaration = {
  kind: "current-data",
  id: "mesh",
  contracts: [legacy, selection, profiles, "asterism.builtin/mesh.connection-settings"],
  version: 3,
  migrations: {
    1(entries, scope) {
      const old = entries.find(entry => entry.contract === legacy);
      if (!old) return entries;
      const value = stateV1.parse(old.data);
      return [...entries.filter(entry => entry !== old), { contract: selection, data: { channelId: value.channelId } },
        ...(scope === "template" ? [] : [{ contract: profiles, data: value.profiles }])];
    },
    // Existing selections stay valid. The new format also permits an explicitly cleared channel.
    2: entries => entries,
  },
};
