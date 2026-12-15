import type { UiText } from "@asterism-app/sdk/contracts";
import { ResourceInspect, ResourceList, ResourceScript } from "@asterism-app/runtime/tools/core";
import { toolsMessages } from "../messages/tools";
import type { ViewRegistry } from "./registry";

const fixedToolLabels: ReadonlyMap<string, UiText> = new Map([
  [ResourceList.name, toolsMessages.toolResourceList],
  [ResourceInspect.name, toolsMessages.toolResourceInspect],
  [ResourceScript.name, toolsMessages.toolResourceScript],
]);

/** Fixed host tool entries carry their own labels; dispatched and plugin tools resolve from their registered implementation view. */
export function resolveToolLabel(name: string, implementation: string | null, views: Pick<ViewRegistry, "toolLabel">): UiText | undefined {
  return fixedToolLabels.get(name) ?? (implementation ? views.toolLabel(implementation) : undefined);
}
