import { describe, expect, it } from "vitest";
import { atBottom, followsOutput } from "./output-follow";

describe("Conversation output", () => {
  it("resumes at the end after scrolling away, including a fractional final offset", () => {
    const document = { scrollHeight: 1200, clientHeight: 400 };
    const away = atBottom({ ...document, scrollTop: 670 });
    expect(away).toBe(false);
    const paused = followsOutput(true, { top: 800, end: 800 }, { top: 670, end: 800 }, false);
    expect(paused).toBe(false);
    const end = atBottom({ ...document, scrollTop: 799.75 });
    expect(end).toBe(true);
    expect(followsOutput(paused, { top: 670, end: 800 }, { top: 799.75, end: 800 }, false)).toBe(true);
  });

  it("can show the entire remainder after collapse without following the next output", () => {
    const collapsed = { scrollTop: 100, scrollHeight: 500, clientHeight: 400 };
    expect(atBottom(collapsed)).toBe(true);
    expect(followsOutput(false, { top: 670, end: 800 }, { top: 100, end: 100 }, false)).toBe(false);
    expect(followsOutput(false, { top: 100, end: 100 }, { top: 100, end: 100 }, false)).toBe(false);
    expect(atBottom({ ...collapsed, scrollHeight: 670 })).toBe(false);
  });

  it("keeps following when a fold clamps the viewport and the footer grows before scroll is observed", () => {
    expect(followsOutput(true, { top: 670, end: 670 }, { top: 100, end: 136 }, false)).toBe(true);
  });

  it("keeps a paused reader paused when native anchoring moves the bottom down", () => {
    expect(followsOutput(false, { top: 100, end: 100 }, { top: 180, end: 180 }, false)).toBe(false);
  });

  it("does not reattach at the bottom of a window with more history below it", () => {
    expect(followsOutput(false, { top: 670, end: 800 }, { top: 800, end: 800 }, true)).toBe(false);
  });
});
