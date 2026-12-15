import { describe, expect, it } from "vitest";
import { mapElectronCursorToCss, webSurfacePartitionName } from "./web-surfaces.ts";

describe("web-surfaces helpers", () => {
  it("maps Electron cursor names to standard CSS cursor keywords", () => {
    expect(mapElectronCursorToCss("hand")).toBe("pointer");
    expect(mapElectronCursorToCss("ibeam")).toBe("text");
    expect(mapElectronCursorToCss("eastwestresize")).toBe("ew-resize");
    expect(mapElectronCursorToCss("GRAB")).toBe("grab");
    expect(mapElectronCursorToCss("custom-unknown")).toBe("default");
  });

  it("produces sanitized plugin-scoped persistent partition names", () => {
    expect(webSurfacePartitionName("asterism.browser")).toBe("persist:asterism-ws-asterism.browser-default");
    expect(webSurfacePartitionName("@acme/my-plugin", "oauth/work")).toBe("persist:asterism-ws-_acme_my-plugin-oauth_work");
  });
});
