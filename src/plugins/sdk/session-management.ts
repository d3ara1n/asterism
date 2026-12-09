import type { SessionManagementServices } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "../lifecycle.ts";

/** Bind host session management to one plugin lifecycle scope. */
export function bindSessionManagement(
  service: SessionManagementServices,
  runs: RunGroup,
  checkAvailable: () => void,
): SessionManagementServices {
  return {
    folders() { checkAvailable(); return service.folders(); },
    list(filter) { checkAvailable(); return service.list(filter); },
    inspect(sessionId) { checkAvailable(); return service.inspect(sessionId); },
    history(sessionId, query) { checkAvailable(); return service.history(sessionId, query); },
    readRecords(sessionId, ids, options) { checkAvailable(); return service.readRecords(sessionId, ids, options); },
    readRecordField(sessionId, recordId, path, options) { checkAvailable(); return service.readRecordField(sessionId, recordId, path, options); },
    search(query) { checkAvailable(); return service.search(query); },
    setCompleted(sessionId, completed) { checkAvailable(); return service.setCompleted(sessionId, completed); },
    setKeepAwake(sessionId, keepAwake) { checkAvailable(); return service.setKeepAwake(sessionId, keepAwake); },
    moveToFolder(sessionId, folderId) { checkAvailable(); return service.moveToFolder(sessionId, folderId); },
    archive(sessionId, options) {
      checkAvailable();
      return runs.start(() => service.archive(sessionId, options), { affectsHistory: false }).done;
    },
    restore(sessionId) { checkAvailable(); return service.restore(sessionId); },
  };
}
