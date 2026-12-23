import { getSchema } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { EditorState } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";
import { describe, expect, it } from "vitest";
import { typingInk, updateWritingDecorations, writingMotionKey } from "./writing-motion";

const empty = EditorState.create({ schema: getSchema([Document, Paragraph, Text]) });
const first = empty.tr.insertText("a").setMeta(writingMotionKey, typingInk(1, "a"));
const afterFirst = empty.apply(first);
const firstRun = updateWritingDecorations(first, DecorationSet.empty);

describe("Composer writing decorations", () => {
  it("lets adjacent insertions finish independently even when they share a boundary", () => {
    const second = afterFirst.tr.insertText("b").setMeta(writingMotionKey, typingInk(2, "b"));
    const active = updateWritingDecorations(second, firstRun);
    const state = afterFirst.apply(second);
    const remaining = (finishedAt: number) => updateWritingDecorations(state.tr.setMeta(writingMotionKey, { finishedAt }), active)
      .find().map(run => state.doc.textBetween(run.from, run.to));
    expect(remaining(1)).toEqual(["b"]);
    expect(remaining(2)).toEqual(["a"]);
  });

  it("keeps intermediate IME text out of the animation and releases held runs on commit", () => {
    const composition = afterFirst.tr.insertText("字").setMeta("composition", 1);
    const held = updateWritingDecorations(composition, firstRun);
    const state = afterFirst.apply(composition);
    expect(held.find().map(run => state.doc.textBetween(run.from, run.to))).toEqual(["a"]);
    const committed = updateWritingDecorations(state.tr.setMeta(writingMotionKey, typingInk(2, "字")), held);
    expect(committed.find().map(run => state.doc.textBetween(run.from, run.to))).toEqual(["字"]);
  });
});
