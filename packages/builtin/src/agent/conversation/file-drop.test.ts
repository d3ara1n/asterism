import { describe, expect, it } from "vitest";
import { referenceDragType } from "@asterism-app/sdk/renderer";
import { classifyFileDrop, droppedDirectoryPaths, droppedPathText, isFileDrag } from "./file-drop";

it("offers file targets without taking over internal reference or plain-text drags", () => {
  expect(isFileDrag(["Files", "text/uri-list"])).toBe(true);
  expect(isFileDrag(["Files", referenceDragType])).toBe(false);
  expect(isFileDrag(["text/plain"])).toBe(false);
});

describe("classifyFileDrop", () => {
  const file = new File(["hello"], "README.md");
  const folder = new File([], "src");
  const secondFile = new File(["world"], "index.ts");

  it("separates files and directories while keeping original order in all", () => {
    const result = classifyFileDrop({
      items: [
        { kind: "file", getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: false }) },
        { kind: "string", getAsFile: () => null },
        { kind: "file", getAsFile: () => folder, webkitGetAsEntry: () => ({ isDirectory: true }) },
        { kind: "file", getAsFile: () => secondFile, webkitGetAsEntry: () => ({ isDirectory: false }) },
      ],
      files: [file, folder, secondFile],
    });
    expect(result.files).toEqual([file, secondFile]);
    expect(result.directories).toEqual([folder]);
    expect(result.all).toEqual([file, folder, secondFile]);
  });

  it("falls back to transfer.files when items are absent", () => {
    const result = classifyFileDrop({ files: [file, secondFile] });
    expect(result.files).toEqual([file, secondFile]);
    expect(result.directories).toEqual([]);
    expect(result.all).toEqual([file, secondFile]);
  });
});

describe("dropped path text", () => {
  const first = new File([], "Summary draft.md");
  const second = new File([], "Notes.md");

  it("keeps native path spelling and drop order, with one path per line", () => {
    const paths = new Map([
      [first, "/Users/me/项目/Summary draft.md"],
      [second, String.raw`C:\Reports\Notes.md`],
    ]);
    expect(droppedPathText([first, second], file => paths.get(file) ?? null))
      .toBe("/Users/me/项目/Summary draft.md\n" + String.raw`C:\Reports\Notes.md`);
  });

  it("rejects the entire batch if a native path is missing, even when a filename is present", () => {
    expect(droppedPathText([first, second], file => file === first ? "/tmp/Summary draft.md" : null)).toBeNull();
  });

  it("treats a file transfer with no accessible files as unavailable", () => {
    expect(droppedPathText([], () => "/not-a-dropped-file")).toBeNull();
  });
});

describe("dropped directory paths", () => {
  const first = new File([], "app");
  const duplicate = new File([], "app");
  const second = new File([], "docs");

  it("resolves unique directory paths in drop order", () => {
    const paths = new Map([
      [first, "/Users/me/repo/app"],
      [duplicate, "/Users/me/repo/app"],
      [second, "/Users/me/repo/docs"],
    ]);
    expect(droppedDirectoryPaths([first, duplicate, second], file => paths.get(file) ?? null))
      .toEqual(["/Users/me/repo/app", "/Users/me/repo/docs"]);
  });

  it("rejects the batch when any dropped directory lacks a local path", () => {
    expect(droppedDirectoryPaths([first, second], file => file === first ? "/Users/me/repo/app" : null)).toBeNull();
  });
});
