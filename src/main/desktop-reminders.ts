import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { RuntimeMessage } from "@asterism-app/runtime/shared/contracts.ts";
import type { DynamicIslandState } from "@asterism-app/runtime/shared/dynamic-island.ts";

export type ReminderEvent = Extract<RuntimeMessage, { kind: "notice" | "resource.disappeared" }>;
export const sameResource = (a: ResourceRef | null, b: ResourceRef) => a?.sessionId === b.sessionId && a.id === b.id;

/** The foreground workbench reads a session; the expanded island keeps reading one resource across focus changes. */
export class DesktopReminders {
  private session: string | null = null;
  private viewed: ResourceRef | null = null;
  private occurrence = 0;
  private marks: DynamicIslandState["notices"] = [];
  get notices() { return this.marks; }

  /** Returns whether the shared unread list changed. Distinct kinds for one resource remain visible in the workbench. */
  receive(event: ReminderEvent): boolean {
    const { sessionId } = event;
    if (event.kind === "resource.disappeared") {
      const ids = event.ids && new Set(event.ids);
      return this.consume(resource => resource.sessionId === sessionId && (!ids || ids.has(resource.id)));
    }
    const resource = { sessionId, id: event.resourceId, kind: event.resourceKind };
    if (this.isViewed(resource)) return false;
    const index = this.marks.findIndex(mark => sameResource(mark.resource, resource) && mark.kind === event.noticeKind);
    this.marks[index < 0 ? this.marks.length : index] = { resource, title: event.title, kind: event.noticeKind, occurrence: ++this.occurrence };
    return true;
  }

  setSession(sessionId: string | null): boolean {
    this.session = sessionId;
    return sessionId !== null && this.consume(resource => this.isViewed(resource));
  }

  setViewed(resource: ResourceRef | null): boolean {
    this.viewed = resource;
    return resource !== null && this.consume(item => this.isViewed(item));
  }

  private isViewed(resource: ResourceRef): boolean {
    return this.session === resource.sessionId || sameResource(this.viewed, resource);
  }

  private consume(matches: (resource: ResourceRef) => boolean): boolean {
    const remaining = this.marks.filter(mark => !matches(mark.resource));
    if (remaining.length === this.marks.length) return false;
    this.marks = remaining;
    return true;
  }
}
