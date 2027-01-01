import { spawn, type IPty } from "node-pty";
import { expect, it, onTestFinished, vi } from "vitest";
import type { TerminalDown } from "@asterism-app/sdk/contracts";
import { SharedTerminal } from "./session.ts";
import * as integration from "./integration.ts";

vi.mock("node-pty", () => ({ spawn: vi.fn() }));

/** Only the native process boundary is replaced. Reads drain the real screen's parsing chain. */
function fixture() {
  let output!: (data: string) => void, exit!: (event: { exitCode: number }) => void;
  const pause = vi.fn(), resume = vi.fn();
  vi.mocked(spawn).mockImplementation(() => ({
    onData(listener: typeof output) { output = listener; },
    onExit(listener: typeof exit) { exit = listener; },
    pause, resume, resize() {},
  }) as unknown as IPty);
  const profile = { id: "test", executable: process.execPath, args: [], commandArgs: [], env: {} };
  const terminal = new SharedTerminal({ cwd: process.cwd(), profile: profile.id },
    () => ({ selected: profile.id, profiles: [profile] }), ".", { failed: vi.fn(), log: vi.fn() });
  onTestFinished(async () => {
    if (terminal.started && terminal.status.state !== "exited" && terminal.status.state !== "failed") exit({ exitCode: 0 });
    await terminal.dispose();
    vi.mocked(spawn).mockReset();
  });
  return { terminal, pause, resume, output: (data: string) => output(data), exit: () => exit({ exitCode: 0 }) };
}

function viewer() {
  const frames: TerminalDown[] = [];
  return { frames, send(frame: TerminalDown) { frames.push(frame); } };
}

it("reports the launched shell before its first prompt and the exit code before the next prompt", async () => {
  const { terminal, output } = fixture();
  const launch = vi.spyOn(integration, "prepareLaunch").mockResolvedValueOnce({ mode: "native", args: [], env: {} });
  onTestFinished(() => { launch.mockRestore(); });
  const header = viewer();
  terminal.attach(header, "status");
  await terminal.start();
  expect(header.frames.at(-1)).toMatchObject({ type: "status", status: { state: "starting", shell: process.execPath } });
  output("\x1b]133;A\x07\x1b]133;C\x07\x1b]133;D;17\x07");
  await terminal.read("screen");
  expect(header.frames.at(-1)).toMatchObject({ type: "status", status: { integration: true, lastExitCode: 17 } });
});

it("keeps status live without replay and gives each screen a single ordered cut of output", async () => {
  const { terminal, output, exit } = fixture();
  const header = viewer(), screen = viewer(), cancelled = viewer();
  terminal.attach(header, "status");
  await terminal.start();
  output("before");
  terminal.attach(cancelled, "screen");
  terminal.detach(cancelled);
  const receive = terminal.attach(screen, "screen");
  output("after");
  receive({ type: "resize", cols: 80, rows: 24 });
  await terminal.read("screen");
  expect(cancelled.frames).toEqual([]);
  expect(screen.frames).toMatchObject([
    { type: "reset", data: expect.stringContaining("before") },
    { type: "output", data: "after" },
    { type: "resize", cols: 80, rows: 24 },
  ]);
  expect(screen.frames[0]).not.toHaveProperty("data", expect.stringContaining("after"));
  exit();
  await terminal.read("screen");
  await terminal.close();
  expect(header.frames.map(frame => frame.type === "status" ? frame.status.state : frame.type))
    .toEqual(["inactive", "starting", "unknown", "exited", "inactive"]);
});

it("distinguishes an unopened or closed terminal from an empty screen and keeps the final screen on exit", async () => {
  const { terminal, exit } = fixture();
  const screen = viewer();
  terminal.attach(screen, "screen");
  await terminal.start();
  exit();
  await terminal.read("screen");
  expect(screen.frames).toMatchObject([{ type: "inactive" }, { type: "reset", data: "" }]);
  await terminal.close();
  expect(screen.frames.at(-1)).toEqual({ type: "inactive" });
  await terminal.start();
  await terminal.read("screen");
  expect(screen.frames.at(-1)).toMatchObject({ type: "reset", data: "" });
});

it("releases only the detached screen's backlog, including when a header remains", async () => {
  const { terminal, output, pause, resume } = fixture();
  await terminal.start();
  const slow = viewer(), other = viewer();
  terminal.attach(viewer(), "status");
  const stale = terminal.attach(slow, "screen");
  const receive = terminal.attach(other);
  output("x".repeat(110_000));
  await terminal.read("screen");
  expect(other.frames.map(frame => frame.type)).toEqual(["reset", "status", "output"]);
  expect(pause).toHaveBeenCalledTimes(1);
  receive({ type: "ack", chars: 90_000 });
  terminal.detach(slow);
  stale({ type: "ack", chars: 110_000 });
  expect(resume).not.toHaveBeenCalled();
  terminal.detach(other);
  expect(resume).toHaveBeenCalledTimes(1);
});

it("does not let a late acknowledgment from the old shell consume new output after restart", async () => {
  const { terminal, output, exit, resume } = fixture();
  await terminal.start();
  const receive = terminal.attach(viewer(), "screen");
  output("a".repeat(20_000));
  exit();
  await terminal.read("screen");
  await terminal.start();
  output("b".repeat(110_000));
  await terminal.read("screen");
  // These completions cover all of the old shell but only 90,000 of the new shell's characters.
  receive({ type: "ack", chars: 20_000 });
  receive({ type: "ack", chars: 90_000 });
  expect(resume).not.toHaveBeenCalled();
  receive({ type: "ack", chars: 20_000 });
  expect(resume).toHaveBeenCalledTimes(1);
});
