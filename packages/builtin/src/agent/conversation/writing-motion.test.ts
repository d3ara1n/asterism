import { getSchema } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { EditorState } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";
import { describe, expect, it } from "vitest";
import { committedInk, typingInk, updateWritingDecorations, writingMotionKey } from "./writing-motion";

const empty = EditorState.create({ schema: getSchema([Document, Paragraph, Text]) });
const first = empty.tr.insertText("a").setMeta(writingMotionKey, typingInk(1, "a"));
const afterFirst = empty.apply(first);
const firstRun = updateWritingDecorations(first, DecorationSet.empty);

describe("Composer writing decorations", () => {
  it("lets adjacent insertions finish independently even when they share a boundary", () => {
    const second = afterFirst.tr.insertText("b").setMeta(writingMotionKey, typingInk(2, "b"));
    const active = updateWritingDecorations(second, firstRun);
    const state = afterFirst.apply(second);
    const remaining = (finishedRun: symbol) => updateWritingDecorations(state.tr.setMeta(writingMotionKey, { finishedRun }), active)
      .find().map(run => state.doc.textBetween(run.from, run.to));
    expect(remaining(first.getMeta(writingMotionKey).spec.run)).toEqual(["b"]);
    expect(remaining(second.getMeta(writingMotionKey).spec.run)).toEqual(["a"]);
  });

  it("keeps the original run when an identical letter is inserted at its old position", () => {
    const second = afterFirst.tr.insertText("a", 1).setMeta(writingMotionKey, typingInk(1, "a"));
    const active = updateWritingDecorations(second, firstRun);
    const finishedRun = first.getMeta(writingMotionKey).spec.run;
    const remaining = updateWritingDecorations(afterFirst.apply(second).tr.setMeta(writingMotionKey, { finishedRun }), active);
    expect(remaining.find().map(run => [run.from, run.to])).toEqual([[1, 2]]);
  });

  it("leaves preedit alone and animates only the replacement when a candidate is confirmed", () => {
    const composition = afterFirst.tr.insertText("zi").setMeta("composition", 1);
    const held = updateWritingDecorations(composition, firstRun);
    const preedit = afterFirst.apply(composition);
    expect(held.find().map(run => preedit.doc.textBetween(run.from, run.to))).toEqual(["a"]);
    const state = preedit.apply(preedit.tr.insertText("字", 2, 4));
    const committed = committedInk(state, preedit.doc, "字");
    const active = updateWritingDecorations(state.tr.setMeta(writingMotionKey, { committed }), held);
    expect(active.find().map(run => state.doc.textBetween(run.from, run.to))).toEqual(["字"]);
  });

  it("does not replay visible text or decorate an unrelated selection on composition end", () => {
    expect(committedInk(afterFirst, afterFirst.doc, "a")).toBeNull();
    expect(committedInk(afterFirst, empty.doc, "字")).toBeNull();
  });
});
