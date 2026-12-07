import { expect, it } from "vitest";
import { referenceDragType } from "@asterism-app/sdk/renderer";
import { isFileDrag } from "./file-drop";

it("offers file targets without taking over internal reference or plain-text drags", () => {
  expect(isFileDrag(["Files", "text/uri-list"])).toBe(true);
  expect(isFileDrag(["Files", referenceDragType])).toBe(false);
  expect(isFileDrag(["text/plain"])).toBe(false);
});
