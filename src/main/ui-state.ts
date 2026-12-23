import Store from "electron-store";
import { app, type WebContents } from "electron";
import { applicationStorage } from "@asterism-app/runtime/shared/application.ts";
import { parseUiState, preferencesChangedChannel, preferencesGetChannel, preferencesSetChannel, preferenceWriteSchema, type UiState, type UiStateKey } from "@asterism-app/runtime/shared/ui-state.ts";

/** UI state is centralized in ui-state.json under userData; it is a cache without migration or backup and resets on corruption. */
let store: Store<Partial<UiState>> | null = null;
function open(): Store<Partial<UiState>> {
  store ??= new Store<Partial<UiState>>({ cwd: app.getPath("userData"), name: applicationStorage.uiStateStore, clearInvalidConfig: true });
  return store;
}

export function readUiState<K extends UiStateKey>(key: K): UiState[K] {
  try { return parseUiState(key, open().get(key)); }
  catch (error) { console.error(`UI state "${key}" could not be read.`, error); return parseUiState(key, undefined); }
}

export function writeUiState<K extends UiStateKey>(key: K, value: UiState[K]): boolean {
  try { open().set({ [key]: value }); return true; }
  catch (error) { console.error(`UI state "${key}" could not be saved.`, error); return false; }
}

const pages = new Set<WebContents>();

/** A page owns its handlers; every open desktop page observes the same accepted writes. */
export function servePreferences(contents: WebContents, trusted: (event: Electron.IpcMainInvokeEvent) => boolean): void {
  pages.add(contents);
  contents.once("destroyed", () => pages.delete(contents));
  contents.ipc.handle(preferencesGetChannel, event => trusted(event) ? readUiState("preferences") : {});
  contents.ipc.handle(preferencesSetChannel, (event, raw) => {
    if (!trusted(event)) return false;
    const write = preferenceWriteSchema.safeParse(raw);
    if (!write.success) return false;
    const { key, value } = write.data;
    const next = { ...readUiState("preferences") };
    if (value === null) delete next[key];
    else next[key] = value;
    if (!writeUiState("preferences", next)) return false;
    for (const page of pages) page.send(preferencesChangedChannel, write.data);
    return true;
  });
}
