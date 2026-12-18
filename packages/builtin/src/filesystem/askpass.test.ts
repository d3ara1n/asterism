import { expect, it } from "vitest";
import { isSudoPeer } from "./askpass.ts";

// A valid inherited route alone says nothing about the process receiving a response.
it("requires a privileged system sudo parent in the originating shell session", () => {
  const peer = { pid: 42, parentPid: 41, parentExecutable: "/usr/bin/sudo", sessionLeader: 40, parentUid: 0 };
  expect(isSudoPeer(peer, 40)).toBe(true);
  expect(isSudoPeer(peer, 10)).toBe(false);
  expect(isSudoPeer({ ...peer, parentExecutable: "/tmp/sudo" }, 40)).toBe(false);
  expect(isSudoPeer({ ...peer, parentExecutable: null }, 40)).toBe(false);
  expect(isSudoPeer({ ...peer, parentUid: 501 }, 40)).toBe(false);
});
