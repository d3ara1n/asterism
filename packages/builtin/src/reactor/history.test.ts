import { expect, it } from "vitest";
import { daysBefore, recentTools } from "./history.ts";

const call = (name: string, implementation: string | null = null) => ({ name, implementation });

it("moves a repeated tool to the front and counts hidden distinct tools rather than calls", () => {
  const { shown, hidden } = recentTools([call("read"), call("grep"), call("exec"), call("read"), call("write"), call("write")], 3);
  expect(shown.map(tool => tool.call.name)).toEqual(["write", "read", "exec"]);
  expect(hidden).toBe(1);
});

it("distinguishes one tool name bound to different implementations", () => {
  const { all } = recentTools([call("read", "a/directory.read"), call("read", "b/note.read"), call("read", "a/directory.read")], 3);
  expect(all.map(tool => tool.call.implementation)).toEqual(["a/directory.read", "b/note.read"]);
});

it("counts calendar days in local time instead of elapsed 24-hour periods", () => {
  const now = new Date(2026, 0, 1, 0, 30).getTime();
  expect(daysBefore(new Date(2025, 11, 31, 23, 50).getTime(), now)).toBe(1);
  expect(daysBefore(new Date(2026, 0, 1, 0, 1).getTime(), now)).toBe(0);
  expect(daysBefore(new Date(2025, 11, 30, 0, 40).getTime(), now)).toBe(2);
});
