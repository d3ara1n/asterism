import { expect, it } from "vitest";
import { initialSelection, islandItems, islandKey, reconcileSelection, resolveIslandItems, viewItem } from "./membership";

const sessions = [{ id: "s", title: "Work", sleeping: false }];
const first = { resource: { sessionId: "s", id: "a", kind: "task" }, title: "Review" };
const second = { resource: { ...first.resource, id: "b" }, title: "Review" };
const third = { resource: { ...first.resource, id: "c" }, title: "Third" };
const idle = { enabled: true, pins: [], notices: [], failure: null };
const success = (pin: typeof first, occurrence: number) => ({ ...pin, kind: "success" as const, occurrence });

it("coalesces work and notices by identity, shows the latest result and excludes passive instances", () => {
  const items = islandItems({ ...idle, pins: [first], notices: [
    success(first, 3), { ...first, kind: "error", occurrence: 2 }, { ...second, kind: "attention", occurrence: 1 },
  ] }, [
    { ...first, id: "work", kind: "work" }, { ...third, id: "open", kind: "instance" },
  ], sessions, null);
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ pinned: true, working: true, notice: "success" });
  expect(items[1]).toMatchObject({ pinned: false, working: false, notice: "attention" });
});

it("a read or pin change keeps the middle resource between its neighbors until leaving it", () => {
  const notices = [success(first, 1), success(second, 3), success(third, 2)];
  const start = reconcileSelection(initialSelection, islandItems({ ...idle, notices }, [], sessions, null));
  const viewing = viewItem(start.item!);
  const read = { ...idle, notices: [notices[0]!, notices[2]!] };
  for (const pins of [[], [second]]) {
    const next = reconcileSelection({ ...start.state, viewing }, islandItems({ ...read, pins }, [], sessions, viewing));
    expect(next.items.map(item => item.resource.id)).toEqual(["a", "b", "c"]);
    expect(next.index).toBe(1);
    expect(next.item?.notice).toBe("success");
  }
  expect(islandItems(read, [], sessions, null).map(item => item.resource.id)).toEqual(["a", "c"]);
});

it("a repeated occurrence can take compact selection once, but never interrupts an expanded view", () => {
  const items = (id: number) => islandItems({ ...idle, pins: [first], notices: [success(second, id)] }, [], sessions, null);
  const start = reconcileSelection(initialSelection, items(1));
  const manual = { ...start.state, selected: islandKey(first.resource) };
  expect(reconcileSelection(manual, items(1)).item?.resource).toEqual(first.resource);
  expect(reconcileSelection(manual, items(2)).item?.resource).toEqual(second.resource);
  const expanded = reconcileSelection({ ...manual, viewing: viewItem(start.items[0]!) }, items(2));
  expect(expanded.item?.resource).toEqual(first.resource);
  expect(reconcileSelection({ ...expanded.state, viewing: null }, items(2)).item?.resource).toEqual(first.resource);
});

it("an active question takes priority over an ordinary completion", () => {
  const attention = { ...first, kind: "attention" as const, occurrence: 1 };
  const items = islandItems({ ...idle, notices: [attention, success(second, 2)] },
    [{ ...first, kind: "work", id: "work" }], sessions, null);
  expect(reconcileSelection(initialSelection, items).item?.resource).toEqual(first.resource);
});

it("uses saved resource identity rather than session presence or a pin's original label", () => {
  const snapshot = { ...idle, pins: [first, second] };
  const items = resolveIslandItems(islandItems(snapshot, [], sessions, null), new Map([["s", [{ ...second.resource, title: "Renamed" }]]]));
  expect(items[0]).toMatchObject({ pinned: true, available: false });
  expect(items[1]).toMatchObject({ title: "Renamed", available: true });
});
