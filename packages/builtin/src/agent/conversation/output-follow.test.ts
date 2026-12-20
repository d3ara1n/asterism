import { describe, expect, it } from "vitest";
import { atBottom, followsOutput } from "./output-follow";

describe("Conversation output", () => {
  it("resumes at the end after scrolling away, including a fractional final offset", () => {
    const document = { scrollHeight: 1200, clientHeight: 400 };
    const away = atBottom({ ...document, scrollTop: 670 });
    expect(away).toBe(false);
    const paused = followsOutput(true, 800, 670, away);
    expect(paused).toBe(false);
    const end = atBottom({ ...document, scrollTop: 799.75 });
    expect(end).toBe(true);
    expect(followsOutput(paused, 670, 799.75, end)).toBe(true);
  });

  it("can show the entire remainder after collapse without following the next output", () => {
    const collapsed = { scrollTop: 100, scrollHeight: 500, clientHeight: 400 };
    expect(atBottom(collapsed)).toBe(true);
    expect(followsOutput(false, 670, 100, true)).toBe(false);
    expect(followsOutput(false, 100, 100, true)).toBe(false);
    expect(atBottom({ ...collapsed, scrollHeight: 670 })).toBe(false);
  });

  it("keeps following when the final layout shortens a reply already being followed", () => {
    expect(followsOutput(true, 670, 100, true)).toBe(true);
  });

  it("does not reattach at the bottom of a window with more history below it", () => {
    expect(followsOutput(false, 670, 800, false)).toBe(false);
  });
});
