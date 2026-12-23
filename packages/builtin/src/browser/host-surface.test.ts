import type { WebSurface } from "@asterism-app/sdk/runtime";
import { expect, it, vi } from "vitest";
import { screenshotOnSurface } from "./host-surface.ts";

const signal = new AbortController().signal;
const viewport = { result: { value: { width: 1280, height: 720, dpr: 2 } } };

it("counts both scaled axes before asking the host to capture a high-DPI viewport", async () => {
  const cdp = vi.fn().mockResolvedValue({ result: { value: { width: 3840, height: 2160, dpr: 2 } } });
  const screenshot = vi.fn();
  await expect(screenshotOnSurface({ cdp, screenshot } as unknown as WebSurface, null, signal))
    .rejects.toMatchObject({ code: "image_too_large" });
  expect(screenshot).not.toHaveBeenCalled();
});

it("measures full-page captures against scrollable content rather than the visible viewport", async () => {
  const cdp = vi.fn().mockResolvedValueOnce(viewport).mockResolvedValue({ cssContentSize: { width: 1280, height: 6251 } });
  const screenshot = vi.fn();
  await expect(screenshotOnSurface({ cdp, screenshot } as unknown as WebSurface, { fullPage: true }, signal))
    .rejects.toMatchObject({ code: "image_too_large" });
  expect(screenshot).not.toHaveBeenCalled();
});

it("checks the element clip even when a full-page capture is also requested", async () => {
  const cdp = vi.fn()
    .mockResolvedValueOnce({ result: { value: { x: 0, y: 0, width: 2000, height: 4000.5, visible: true } } })
    .mockResolvedValue(viewport);
  const screenshot = vi.fn();
  await expect(screenshotOnSurface({ cdp, screenshot } as unknown as WebSurface, { selector: "canvas", fullPage: true }, signal))
    .rejects.toMatchObject({ code: "image_too_large" });
  expect(screenshot).not.toHaveBeenCalled();
});
