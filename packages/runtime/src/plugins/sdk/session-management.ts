import type { Lifetime, SessionServices } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "../lifecycle.ts";

/** Bind host session management to one plugin lifecycle scope. */
export function bindSessionManagement(
  service: Omit<SessionServices, "create">,
  runs: RunGroup,
  lifetime: Lifetime,
  checkAvailable: () => void,
): Omit<SessionServices, "create"> {
  const scopeSignal = (signal?: AbortSignal) => signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
  return {
    folders() { checkAvailable(); return service.folders(); },
    list(filter) { checkAvailable(); return service.list(filter); },
    inspect(sessionId) { checkAvailable(); return service.inspect(sessionId); },
    history(sessionId, query) { checkAvailable(); return service.history(sessionId, query); },
    readRecords(sessionId, ids) { checkAvailable(); return service.readRecords(sessionId, ids); },
    search(query) { checkAvailable(); return service.search(query); },
    setCompleted(sessionId, completed) { checkAvailable(); return service.setCompleted(sessionId, completed); },
    setKeepAwake(sessionId, keepAwake) { checkAvailable(); return service.setKeepAwake(sessionId, keepAwake); },
    moveToFolder(sessionId, folderId) { checkAvailable(); return service.moveToFolder(sessionId, folderId); },
    open(sessionId) { checkAvailable(); return service.open(sessionId); },
    archive(sessionId, options) {
      checkAvailable();
      return runs.start(() => service.archive(sessionId, options), { affectsHistory: false }).done;
    },
    restore(sessionId) { checkAvailable(); return service.restore(sessionId); },
    watch(sessionId, listener, options) {
      checkAvailable();
      return service.watch(sessionId, listener, { signal: scopeSignal(options?.signal) });
    },
    registerInteraction(scope, options) {
      checkAvailable();
      return service.registerInteraction(scope, { signal: scopeSignal(options?.signal) });
    },
    isInteractive(sessionId) {
      checkAvailable();
      return service.isInteractive(sessionId);
    },
  };
}
