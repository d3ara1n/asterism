import { expect, it } from "vitest";
import type { RuntimeNotice } from "@asterism-app/runtime/shared/notifications.ts";
import { DesktopReminders } from "./desktop-reminders.ts";

function notice(sessionId: string, resourceId: string, noticeKind: RuntimeNotice["noticeKind"] = "success"): RuntimeNotice {
  return {
    kind: "notice", sessionId, sessionTitle: sessionId, resourceId, resourceKind: "agent", title: resourceId, noticeKind,
  };
}

it("consumes one expanded resource beside a visible workbench session, and resumes each independently", () => {
  const reminders = new DesktopReminders();
  reminders.receive(notice("a", "one"));
  reminders.receive(notice("a", "two"));
  reminders.receive(notice("b", "one"));
  reminders.receive(notice("b", "two"));
  reminders.setViewed({ sessionId: "a", id: "one", kind: "agent" });
  expect(reminders.notices.map(mark => [mark.resource.sessionId, mark.resource.id])).toEqual([
    ["a", "two"], ["b", "one"], ["b", "two"],
  ]);
  reminders.setSession("b");
  reminders.receive(notice("a", "one", "attention"));
  reminders.receive(notice("b", "three"));
  expect(reminders.notices.map(mark => mark.title)).toEqual(["two"]);

  reminders.setViewed(null);
  reminders.receive(notice("a", "one"));
  reminders.receive(notice("b", "two"));
  expect(reminders.notices.map(mark => mark.resource.sessionId)).toEqual(["a", "a"]);
  reminders.setSession(null);
  reminders.receive(notice("b", "one"));
  expect(reminders.notices.map(mark => mark.resource.sessionId)).toEqual(["a", "a", "b"]);
});

it("updates a repeated kind without losing other kinds and drops only the disappeared resource's marks", () => {
  const reminders = new DesktopReminders();
  reminders.receive(notice("a", "one"));
  reminders.receive(notice("a", "one", "error"));
  reminders.receive({ ...notice("a", "one"), title: "Renamed" });
  expect(reminders.notices[0]!.occurrence).toBeGreaterThan(reminders.notices[1]!.occurrence);
  expect(reminders.notices.map(mark => [mark.kind, mark.title])).toEqual([["success", "Renamed"], ["error", "one"]]);
  reminders.receive(notice("b", "one"));
  reminders.receive(notice("a", "two"));
  reminders.receive({ kind: "resource.disappeared", sessionId: "a", ids: ["one"] });
  expect(reminders.notices.map(mark => [mark.resource.sessionId, mark.resource.id])).toEqual([["b", "one"], ["a", "two"]]);
});
