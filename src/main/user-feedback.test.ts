import { beforeEach, expect, it, vi } from "vitest";
import { serveUserFeedback } from "./user-feedback.ts";

const { handle, send } = vi.hoisted(() => ({ handle: vi.fn(), send: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { handle } }));
vi.mock("@sentry/electron/main", () => ({ makeElectronTransport: () => ({ send }) }));

beforeEach(() => vi.resetAllMocks());

it("accepts feedback from the trusted frame, not an attachment-bearing submission", async () => {
  const frame = {};
  serveUserFeedback(event => event === frame);
  const submit = handle.mock.calls[0]![1];
  await expect(submit({}, "Suggestion")).rejects.toThrow();
  await expect(submit(frame, { message: "Suggestion", logs: ["private"] })).rejects.toThrow();
  await expect(submit(frame, " \n ")).rejects.toThrow();
  await expect(submit(frame, "Suggestion", "not an email")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValue({ statusCode: 200 });
  await submit(frame, "Suggestion");
  const [, items] = send.mock.calls[0]![0];
  expect(items).toEqual([[{ type: "feedback" }, {
    event_id: expect.any(String), timestamp: expect.any(Number), level: "info", type: "feedback",
    contexts: { feedback: { message: "Suggestion" } },
  }]]);
});

it("includes the supplied contact email only on that submission", async () => {
  serveUserFeedback(() => true);
  const submit = handle.mock.calls[0]![1];
  send.mockResolvedValue({ statusCode: 200 });
  await submit({}, "Report", " person@example.org ");
  await submit({}, "Another report", "");
  const feedback = send.mock.calls.map(([envelope]) => envelope[1][0][1].contexts.feedback);
  expect(feedback[0].contact_email).toBe("person@example.org");
  expect(feedback[1]).not.toHaveProperty("contact_email");
});

it("does not acknowledge an SDK drop or a server rejection as delivered", async () => {
  serveUserFeedback(() => true);
  const submit = handle.mock.calls[0]![1];
  send.mockResolvedValueOnce({}).mockResolvedValueOnce({ statusCode: 429 });
  await expect(submit({}, "Report")).rejects.toThrow();
  await expect(submit({}, "Report")).rejects.toThrow();
});
