import { describe, expect, it } from "vitest";
import { referenceAtCaret, referenceTriggerAllowedAfter } from "./reference-trigger.ts";

describe("Reference triggers", () => {
  it("opens the @ trigger after line start, spaces, CJK text and chips, but not inside Latin words", () => {
    for (const previous of ["", " ", "\n", "看", "，", "\uFFFC", "("]) expect(referenceTriggerAllowedAfter(previous)).toBe(true);
    for (const previous of ["a", "Z", "7", "_"]) expect(referenceTriggerAllowedAfter(previous)).toBe(false);
  });

  it("replaces only the last trigger through the caret, leaving the rest of the line intact", () => {
    const text = "@甲 请@乙确认";
    expect(referenceAtCaret(text, 6, 6)).toEqual({ from: 4, to: 6, query: "乙" });
  });

  it("ends the query at whitespace and ignores selected text", () => {
    expect(referenceAtCaret("@a b", 4, 4)).toBeNull();
    expect(referenceAtCaret("@abc", 2, 4)).toBeNull();
  });

  it("only bypasses the address boundary for the button's own trigger", () => {
    expect(referenceAtCaret("a@b", 3, 3)).toBeNull();
    expect(referenceAtCaret("a@b", 3, 3, 1)).toEqual({ from: 1, to: 3, query: "b" });
    expect(referenceAtCaret("a@b@c", 5, 5, 1)).toBeNull();
  });
});
