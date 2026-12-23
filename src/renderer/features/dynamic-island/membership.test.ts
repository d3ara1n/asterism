import { expect, it } from "vitest";
import { islandItems, islandKey, selectedIndex } from "./membership";

const sessions = [{ id: "s", title: "Work", sleeping: false }];
const first = { resource: { sessionId: "s", id: "a", kind: "task" }, title: "Review" };
const second = { resource: { sessionId: "s", id: "b", kind: "task" }, title: "Review" };
const idle = { enabled: true, pins: [], notices: [] };

it("coalesces work and distinct notices by resource, not title, and excludes passive instances", () => {
  const items = islandItems({ ...idle, pins: [first], notices: [
    { ...first, kind: "error" }, { ...first, kind: "success" }, { ...second, kind: "attention" },
  ] }, [
    { ...first, id: "work", kind: "work" },
    { ...first, resource: { ...first.resource, id: "c" }, id: "open", kind: "instance" },
  ], sessions, null);
  expect(items).toHaveLength(2);
  expect(items.find(item => item.resource.id === "a")).toMatchObject({ pinned: true, working: true, notice: "error" });
  expect(items.find(item => item.resource.id === "b")).toMatchObject({ pinned: false, working: false, notice: "attention" });
});

it("keeps a read item only for the duration of viewing unless independently pinned", () => {
  const [viewed] = islandItems({ ...idle, notices: [{ ...first, kind: "success" }] }, [], sessions, null);
  expect(islandItems(idle, [], sessions, viewed!)).toMatchObject([{ resource: first.resource, notice: null }]);
  expect(islandItems(idle, [], sessions, null)).toEqual([]);
  expect(islandItems({ ...idle, pins: [first] }, [], sessions, null)).toMatchObject([{ pinned: true }]);
});

it("surfaces a new reminder without stealing an expanded item or undoing a manual switch", () => {
  const notices = [{ ...second, kind: "success" as const }];
  const items = islandItems({ ...idle, notices, pins: [first] }, [], sessions, null);
  const selected = islandKey(first.resource);
  expect(items[selectedIndex(items, selected, false, notices, [])]?.resource).toEqual(second.resource);
  expect(items[selectedIndex(items, selected, true, notices, [])]?.resource).toEqual(first.resource);
  expect(items[selectedIndex(items, selected, false, [...notices], notices)]?.resource).toEqual(first.resource);
});
