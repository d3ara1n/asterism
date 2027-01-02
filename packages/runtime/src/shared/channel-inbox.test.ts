import { describe, expect, it, vi } from "vitest";
import { ChannelInbox } from "./channel-inbox.ts";

describe("Channel inbox", () => {
  it("stops replay at close, even when more frames arrived before registration", () => {
    const inbox = new ChannelInbox();
    const seen: unknown[] = [];
    inbox.receive(1);
    inbox.receive(2);
    inbox.onMessage(data => { seen.push(data); inbox.close(); });
    expect(seen).toEqual([1]);
  });

  it("delivers the backlog only to the first listener before reentrant messages", () => {
    const inbox = new ChannelInbox();
    const first: unknown[] = [], second: unknown[] = [];
    inbox.receive("A");
    inbox.receive("B");
    const unsubscribe = inbox.onMessage(data => {
      first.push(data);
      if (data === "A") {
        inbox.onMessage(value => second.push(value));
        inbox.receive("C");
      }
    });
    unsubscribe();
    inbox.receive("D");
    expect(first).toEqual(["A", "B", "C"]);
    expect(second).toEqual(["C", "D"]);
  });

  it("starts replacement subscriptions on the next frame, including reentrant frames", () => {
    const inbox = new ChannelInbox();
    const first: unknown[] = [], second: unknown[] = [];
    const other = (data: unknown) => second.push(data);
    const listener = (data: unknown) => {
      first.push(data);
      if (first.length !== 1) return;
      removeFirst();
      inbox.onMessage(listener);
      removeSecond();
      inbox.onMessage(other);
      inbox.receive("B");
    };
    const removeFirst = inbox.onMessage(listener);
    const removeSecond = inbox.onMessage(other);
    inbox.receive("A");
    expect(first).toEqual(["A", "B"]);
    expect(second).toEqual(["B"]);
  });

  it("stops a live frame at close even after a listener joins during delivery", () => {
    const inbox = new ChannelInbox();
    const seen: unknown[] = [];
    inbox.onMessage(() => {
      inbox.onMessage(data => seen.push(data));
      inbox.close();
    });
    inbox.onMessage(data => seen.push(data));
    inbox.receive(1);
    expect(seen).toEqual([]);
  });

  it("reports synchronous errors without interrupting registration, replay or other listeners", () => {
    const inbox = new ChannelInbox();
    const seen: unknown[] = [];
    const error = new Error("Bad frame");
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      inbox.receive(1);
      inbox.receive(2);
      const unsubscribe = inbox.onMessage(data => {
        if (data !== 2) throw error;
        seen.push(data);
      });
      inbox.onMessage(data => seen.push(data));
      inbox.receive(3);
      unsubscribe();
      expect(seen).toEqual([2, 3]);
      expect(report).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenCalledWith(expect.any(String), error);
    } finally { report.mockRestore(); }
  });
});
