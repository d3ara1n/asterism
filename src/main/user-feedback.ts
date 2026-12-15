import { randomUUID } from "node:crypto";
import { ipcMain } from "electron";
import { makeElectronTransport } from "@sentry/electron/main";
import { z } from "zod";
import { feedbackEmailLimit, feedbackTextLimit, userFeedbackChannel } from "@asterism-app/runtime/shared/user-feedback.ts";
import { sentryDsn } from "./sentry-project.ts";

export function serveUserFeedback(trusted: (event: Electron.IpcMainInvokeEvent) => boolean): () => void {
  const dsn = new URL(sentryDsn);
  // Use the SDK transport without initializing a client or inheriting its telemetry scope.
  const transport = makeElectronTransport({
    url: `${dsn.origin}/api${dsn.pathname}/envelope/?sentry_key=${dsn.username}&sentry_version=7`,
    recordDroppedEvent: () => {},
  });
  ipcMain.handle(userFeedbackChannel, async (event, raw: unknown, email: unknown) => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    if (typeof raw !== "string" || raw.length > feedbackTextLimit || !raw.trim()) throw new Error("Invalid feedback text.");
    if (email !== undefined && typeof email !== "string") throw new Error("Invalid contact email.");
    const contactEmail = email?.trim();
    if (contactEmail && (contactEmail.length > feedbackEmailLimit || !z.regexes.html5Email.test(contactEmail))) throw new Error("Invalid contact email.");
    const event_id = randomUUID().replaceAll("-", "");
    const now = new Date();
    const response = await transport.send([{ event_id, sent_at: now.toISOString() }, [[{ type: "feedback" }, {
      type: "feedback", event_id, timestamp: now.getTime() / 1000, level: "info",
      contexts: { feedback: { message: raw.trim(), ...(contactEmail && { contact_email: contactEmail }) } },
    }]]]);
    // A rate-limited envelope can be dropped locally with no status code.
    if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) throw new Error("Feedback was not accepted.");
  });
  return () => ipcMain.removeHandler(userFeedbackChannel);
}
