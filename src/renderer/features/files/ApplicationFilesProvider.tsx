import { DialogSlot } from "@asterism-app/ui/ui/dialog-slot";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Folder, ArrowUp } from "lucide-react";
import { RendererApplicationProvider, type RendererApplicationServices, useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import type { DirectoryListing } from "@asterism-app/runtime/shared/directory-browser";
import { creationMessages as messages } from "../../messages/creation";
import { runtime } from "../../runtime";

interface Request { initialPath?: string; finish(path: string | null): void }

function DirectoryPicker({ initialPath, finish }: Request) {
  const i18n = useI18n();
  const [address, setAddress] = useState(initialPath ?? "");
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState({ path: initialPath });
  const [loading, setLoading] = useState(true);
  const browse = (path?: string) => { setLoading(true); setError(null); setQuery({ path }); };
  useEffect(() => {
    let active = true;
    void runtime.listDirectories(query).then(result => {
      if (!active) return;
      setLoading(false);
      if (!result.ok) { setError(result.error.message); return; }
      setListing(result.listing); setAddress(result.listing.path);
    });
    return () => { active = false; };
  }, [query]);
  return <Dialog open onOpenChange={open => { if (!open) finish(null); }}><DialogContent>
    <DialogHeader><DialogTitle>{i18n.text(messages.chooseDirectory)}</DialogTitle>
      <DialogDescription>{i18n.text(messages.hostDirectoryHint)}</DialogDescription></DialogHeader>
    <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); browse(address); }}>
      <IconButton type="button" label={i18n.text(messages.parentDirectory)} disabled={loading || !listing?.parent}
        onClick={() => browse(listing?.parent ?? undefined)}><ArrowUp /></IconButton>
      <Input value={address} aria-label={i18n.text(messages.directoryPath)} spellCheck={false} autoComplete="off" onChange={e => setAddress(e.target.value)} />
      <Button type="submit" variant="secondary" disabled={loading}>{i18n.text(messages.goToDirectory)}</Button>
    </form>
    <div className="flex h-60 flex-col overflow-auto rounded-md border p-1" aria-busy={loading}>
      {loading ? <p className="type-caption p-2">{i18n.text(commonMessages.loading)}</p> : error ? <p role="alert" className="type-caption p-2 text-destructive">{error}</p>
        : listing?.children.length ? listing.children.map(child => <Button key={child.path} variant="ghost" className="shrink-0 justify-start" onClick={() => browse(child.path)}>
          <Folder /><span className="truncate">{child.name}</span></Button>) : <p className="type-caption p-2">{i18n.text(messages.noSubdirectories)}</p>}
    </div>
    <DialogFooter><Button variant="outline" onClick={() => finish(null)}>{i18n.text(commonMessages.cancel)}</Button>
      <Button disabled={loading || error !== null || listing?.path !== address} onClick={() => finish(listing!.path)}>{i18n.text(messages.selectDirectory)}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

export function ApplicationFilesProvider({ services, children }: { services: Omit<RendererApplicationServices, "pickDirectory">; children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<((path: string | null) => void) | null>(null);
  useEffect(() => () => pending.current?.(null), []);
  const pickDirectory = useCallback((initialPath?: string) => new Promise<string | null>((resolve, reject) => {
    if (pending.current) { reject(new Error("A directory picker is already open.")); return; }
    pending.current = resolve;
    setRequest({ initialPath, finish(path) { pending.current = null; setRequest(null); resolve(path); } });
  }), []);
  const value = useMemo(() => ({ ...services, pickDirectory }), [services, pickDirectory]);
  return <RendererApplicationProvider value={value}>{children}<DialogSlot>{request && <DirectoryPicker {...request} />}</DialogSlot></RendererApplicationProvider>;
}
