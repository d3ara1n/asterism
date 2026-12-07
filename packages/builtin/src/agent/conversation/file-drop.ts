import { referenceDragType } from "@asterism-app/sdk/renderer";

/** Only transfer types are available during hover. Internal reference drags belong to the editor. */
export function isFileDrag(types: readonly string[]): boolean {
  return types.includes("Files") && !types.includes(referenceDragType);
}
