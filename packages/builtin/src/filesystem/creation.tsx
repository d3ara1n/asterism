import { Folder } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n, useRendererCalls, useRendererApplication, type CreationInputProps } from "@asterism-app/sdk/renderer";
import { Field, FieldLabel, FieldError } from "@asterism-app/ui/ui/field";
import { Input } from "@asterism-app/ui/ui/input";
import { Button } from "@asterism-app/ui/ui/button";
import { cn } from "@asterism-app/ui/utils";
import { commonMessages } from "../messages/common";
import { filesystemMessages } from "../messages/filesystem";
import { directoryBaseName, readHomeAssemblyPreferences, rememberDirectories, writeHomeAssemblyPreferences } from "../home/assembly-state";
import { CreationForm } from "../shared/creation-form";
import { ReadDirectoryDefaults } from "./contract";

export function DirectoryInput({ initialInput, busy, resolve, cancel }: CreationInputProps<{ path: string; title?: string }>) {
  const i18n = useI18n(), application = useRendererApplication();
  const calls = useRendererCalls();
  const [recentDirectories] = useState(() => readHomeAssemblyPreferences().recentDirectories);
  const [path, setPath] = useState(initialInput?.path ?? "");
  const [title, setTitle] = useState(initialInput?.title ?? "");
  const [loading, setLoading] = useState(initialInput?.path === undefined);
  const [browsing, setBrowsing] = useState(false);
  const [pathError, setPathError] = useState<import("@asterism-app/sdk/contracts").UiText | null>(null);
  useEffect(() => {
    if (initialInput?.path !== undefined) return;
    const controller = new AbortController();
    void calls.invoke(ReadDirectoryDefaults, {}, { signal: controller.signal }).then(defaults => {
      if (!controller.signal.aborted) setPath(defaults.path);
    }).catch(error => {
      if (!controller.signal.aborted) setPathError(String(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [calls, initialInput?.path]);
  const browse = async () => {
    setBrowsing(true);
    setPathError(null);
    try {
      const picked = await application.pickDirectory(path);
      if (picked) setPath(picked);
    } catch {
      setPathError(filesystemMessages.directoryBrowseFailed);
    } finally { setBrowsing(false); }
  };
  const submit = async () => {
    const trimmed = path.trim();
    const ok = await resolve({ path: trimmed, ...(title.trim() ? { title: title.trim() } : {}) });
    if (ok && trimmed) {
      const prefs = readHomeAssemblyPreferences();
      writeHomeAssemblyPreferences({ ...prefs, recentDirectories: rememberDirectories(prefs.recentDirectories, [trimmed]) });
    }
    return ok;
  };
  return <CreationForm busy={busy} disabled={loading || browsing} onCancel={cancel} onSubmit={submit}>
    <Field>
      <FieldLabel htmlFor="directory-title">{i18n.formatMessage(commonMessages.name)}</FieldLabel>
      <Input id="directory-title" autoFocus maxLength={160} value={title} placeholder={i18n.formatMessage(filesystemMessages.directoryTitlePlaceholder)} onChange={e => setTitle(e.target.value)} />
    </Field>
    <Field>
      <FieldLabel htmlFor="directory-path">{i18n.formatMessage(filesystemMessages.absolutePath)}</FieldLabel>
      <div className="flex gap-2">
        <Input id="directory-path" maxLength={4096} spellCheck={false} autoComplete="off" disabled={loading}
          aria-invalid={!!pathError} aria-describedby={pathError ? "directory-path-error" : undefined}
          value={path} onChange={e => { setPath(e.target.value); setPathError(null); }} />
        <Button type="button" variant="secondary" disabled={loading || browsing} onClick={() => { void browse(); }}>{i18n.formatMessage(filesystemMessages.browse)}</Button>
      </div>
      {pathError && <FieldError id="directory-path-error">{i18n.text(pathError)}</FieldError>}
    </Field>
    {recentDirectories.length > 0 && <Field>
      <FieldLabel>{i18n.text(filesystemMessages.recentDirectoriesLabel)}</FieldLabel>
      <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto rounded-md border p-1">
        {recentDirectories.map(recent => {
          const selected = path.trim() === recent;
          return <button key={recent} type="button" disabled={busy}
            onClick={() => { setPath(recent); setPathError(null); }}
            className={cn(
              "flex w-full items-center gap-2 rounded-[calc(var(--radius)-2px)] px-2 py-1 text-left transition-colors",
              selected ? "bg-selected text-selected-foreground" : "hover:bg-accent",
            )}>
            <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium">{directoryBaseName(recent)}</div>
              <div className="type-caption truncate text-muted-foreground">{recent}</div>
            </div>
          </button>;
        })}
      </div>
    </Field>}
  </CreationForm>;
}
