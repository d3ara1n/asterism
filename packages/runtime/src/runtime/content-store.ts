import { createHash, randomUUID, type Hash } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { applicationStorage } from "../shared/application.ts";
import { belongsTo, contentRefSchema, type ContentRef, type ContentRange, type Json } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ContentReader, type ContentScope } from "@asterism-app/sdk/runtime";
import { contentReferences } from "../storage/content-references.ts";
import { contentChunkSize, sameContentTarget, type ContentTarget } from "../shared/content.ts";

export const contentSchemaSql = `
  CREATE TABLE contents (id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, size INTEGER NOT NULL) STRICT;
  CREATE TABLE content_roots (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('data', 'record')),
    root_id TEXT NOT NULL, content_id TEXT NOT NULL REFERENCES contents(id),
    PRIMARY KEY(session_id, object_id, kind, root_id, content_id)
  ) STRICT;
  CREATE INDEX content_roots_content ON content_roots(content_id);
  CREATE TABLE template_content_roots (
    template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
    content_id TEXT NOT NULL REFERENCES contents(id),
    PRIMARY KEY(template_id, content_id)
  ) STRICT;
  CREATE INDEX template_content_roots_content ON template_content_roots(content_id);
`;
export interface ContentAccess { owner?: string; sessionId?: string; objectId?: string; templateId?: string; scope?: ContentLease; recordIds?: ReadonlySet<string>; allowHandover?: boolean; check?(): void }
export type { ContentTarget } from "../shared/content.ts";
export interface CapturedContent {
  reader: ContentReader;
  close(): Promise<void>;
}
interface Stored { id: string; size: number; digest: string }
interface Upload { id: string; scope: ContentLease; file: FileHandle; path: string; size: number; hash: Hash; tail: Promise<unknown>; sealed: boolean }
const unavailable = (message: string): never => { throw new PluginApiError("unavailable", message); };
const invalid = (message: string): never => { throw new PluginApiError("invalid_argument", message); };

/** Drafts and attempts hold independently; close releases holds only after actual IO finishes. */
export class ContentLease {
  readonly id = randomUUID();
  readonly refs = new Set<string>();
  readonly controller = new AbortController();
  readonly pending = new Set<Promise<unknown>>();
  readonly readers = new Set<() => void>();
  closed = false;
  private closing?: Promise<void>;
  constructor(readonly store: ContentStore, readonly target?: ContentTarget) {}
  check(): void { if (this.closed || this.controller.signal.aborted) unavailable("The content scope is closed or cancelled."); }
  add(id: string): void { this.check(); if (!this.refs.has(id)) { this.refs.add(id); this.store.pin(id); } }
  release(ref: ContentRef): void {
    this.check();
    const id = ref["$asterism.content"];
    if (this.refs.delete(id)) this.store.unpin(id);
  }
  track<T>(work: Promise<T>): Promise<T> {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work)).catch(() => {});
    return work;
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true; this.controller.abort();
    this.closing = (async () => {
      await Promise.allSettled([...this.pending]);
      await this.store.abortScope(this);
      for (const release of [...this.readers]) release();
      for (const id of this.refs) this.store.unpin(id);
      this.refs.clear(); this.store.forget(this); this.store.releaseHandover(this);
    })();
    return this.closing;
  }
}

/** Seal files first and register references transactionally; one runtime serially coordinates references and reclamation. */
export class ContentStore {
  private readonly readers = new WeakMap<ContentReader["read"], ContentAccess>();
  private readonly pins = new Map<string, number>();
  private readonly leases = new Map<string, ContentLease>();
  private readonly uploads = new Map<string, Upload>();
  private readonly candidates = new Set<string>();
  /** Request holds for an object retain staged tool content until result records register roots; visible only to commits from the same object. */
  private readonly handovers = new Map<string, Set<ContentLease>>();
  handover(sessionId: string, objectId: string): ContentLease {
    const key = `${sessionId}\0${objectId}`, lease = this.scope();
    const leases = this.handovers.get(key) ?? new Set();
    leases.add(lease);
    this.handovers.set(key, leases);
    return lease;
  }
  releaseHandover(lease: ContentLease): void {
    for (const [key, leases] of this.handovers) {
      leases.delete(lease);
      if (!leases.size) this.handovers.delete(key);
    }
  }
  private collecting = false;
  private closed = false;
  constructor(private readonly db: DatabaseSync, private readonly root: string) {
    mkdirSync(join(root, applicationStorage.sealedContentDirectory), { recursive: true });
    mkdirSync(join(root, applicationStorage.temporaryContentDirectory), { recursive: true });
  }
  /** Called explicitly by application startup after data preparation and reference validation. */
  collectStartup(): void {
    const { db, root } = this;
    rmSync(join(root, applicationStorage.temporaryContentDirectory), { recursive: true, force: true });
    mkdirSync(join(root, applicationStorage.temporaryContentDirectory), { recursive: true });
    // Crashes can occur between sealing and indexing; clean up only files owned by this module.
    const known = new Set((db.prepare("SELECT id FROM contents").all() as { id: string }[]).map(row => row.id));
    const sealed = join(root, applicationStorage.sealedContentDirectory);
    for (const name of readdirSync(sealed)) if (!known.has(name)) this.candidates.add(name);
    for (const { id } of db.prepare(`SELECT id FROM contents
      WHERE NOT EXISTS (SELECT 1 FROM content_roots r WHERE r.content_id = contents.id)
      AND NOT EXISTS (SELECT 1 FROM template_content_roots r WHERE r.content_id = contents.id)`).all() as { id: string }[])
      this.candidates.add(id);
    this.collect();
  }
  private path(id: string): string { return join(this.root, applicationStorage.sealedContentDirectory, id); }
  scope(target?: ContentTarget): ContentLease {
    if (this.closed) unavailable("The content store is closed.");
    const scope = new ContentLease(this, target && { ...target });
    this.leases.set(scope.id, scope); return scope;
  }
  getScope(id: string): ContentLease { const scope = this.leases.get(id); if (!scope) unavailable("The content input is unavailable."); scope!.check(); return scope!; }
  fork(id: string | undefined, target: ContentTarget): ContentLease {
    const source = id ? this.getScope(id) : undefined;
    if (source) {
      const bound = source.target;
      if (!bound || !sameContentTarget(bound, target, true)) invalid("The content input belongs to another command.");
    }
    const scope = this.scope(target);
    for (const ref of source?.refs ?? []) scope.add(ref);
    return scope;
  }
  pin(id: string): void { this.pins.set(id, (this.pins.get(id) ?? 0) + 1); }
  unpin(id: string): void { const count = (this.pins.get(id) ?? 1) - 1; if (count) this.pins.set(id, count); else { this.pins.delete(id); this.candidates.add(id); } this.scheduleCollection(); }
  forget(scope: ContentLease): void { this.leases.delete(scope.id); this.scheduleCollection(); }
  private scheduleCollection(): void {
    if (this.collecting || this.closed) return;
    this.collecting = true;
    queueMicrotask(() => { this.collecting = false; if (!this.closed) this.collect(); });
  }
  collect(): void {
    // Does not interleave with synchronous write transactions; active IO pins before the first await.
    if (this.db.isTransaction) return;
    for (const id of [...this.candidates]) {
      if (this.pins.has(id)) continue;
      try {
        if (!this.db.prepare("SELECT 1 FROM content_roots WHERE content_id = ? UNION ALL SELECT 1 FROM template_content_roots WHERE content_id = ? LIMIT 1").get(id, id)) {
          // Remove the digest lookup first: a failed unlink leaves an orphan, not a broken deduplication hit.
          this.db.prepare("DELETE FROM contents WHERE id = ?").run(id);
          rmSync(this.path(id), { force: true });
        }
        this.candidates.delete(id);
      } catch (error) { console.error("Unreferenced content could not be removed.", error); }
    }
  }
  private stored(ref: ContentRef): Stored {
    const parsed = contentRefSchema.safeParse(ref);
    if (!parsed.success) invalid("Invalid content reference.");
    const row = this.db.prepare("SELECT id, size, digest FROM contents WHERE id = ?").get(parsed.data!["$asterism.content"]) as Stored | undefined;
    if (!row) unavailable("The referenced content is unavailable.");
    return row!;
  }
  assert(ref: ContentRef, access: ContentAccess): Stored {
    access.check?.(); access.scope?.check();
    const row = this.stored(ref);
    if (access.scope?.refs.has(row.id)) return row;
    if (access.templateId && this.db.prepare("SELECT 1 FROM template_content_roots WHERE template_id = ? AND content_id = ?")
      .get(access.templateId, row.id)) return row;
    if (access.allowHandover !== false && access.sessionId
      && [...this.handovers.get(`${access.sessionId}\0${access.objectId ?? ""}`) ?? []].some(lease => lease.refs.has(row.id))) return row;
    if (access.sessionId) {
      const roots = this.db.prepare("SELECT kind, root_id FROM content_roots WHERE session_id = ? AND object_id = ? AND content_id = ?")
        .all(access.sessionId, access.objectId ?? "", row.id) as { kind: string; root_id: string }[];
      if (roots.some(root => root.kind === "data"
        ? !access.owner || belongsTo(access.owner, root.root_id)
        : access.recordIds?.has(root.root_id))) return row;
    }
    throw new PluginApiError("foreign_resource", "The content does not belong to this input or object.");
  }
  validate(value: Json, access: ContentAccess): void { for (const ref of contentReferences(value)) this.assert(ref, access); }
  /** Templates hold independent persistent dependency roots; new object content roots can still be created after source session deletion. */
  bindTemplate(templateId: string, access: ContentAccess, value: Json): void {
    if (!this.db.isTransaction) throw new Error("Template content roots require a transaction.");
    const insert = this.db.prepare("INSERT OR IGNORE INTO template_content_roots VALUES (?, ?)");
    for (const ref of contentReferences(value)) {
      const row = this.assert(ref, access);
      insert.run(templateId, row.id);
    }
  }
  releaseTemplate(templateId: string): void {
    if (!this.db.isTransaction) throw new Error("Template content roots require a transaction.");
    for (const row of this.db.prepare("SELECT content_id FROM template_content_roots WHERE template_id = ?").all(templateId) as { content_id: string }[])
      this.candidates.add(row.content_id);
    this.db.prepare("DELETE FROM template_content_roots WHERE template_id = ?").run(templateId);
    this.scheduleCollection();
  }
  /** Validate the entire batch before changing the destination. Duplicate refs share a pin. */
  retainRefs(destination: ContentLease, refs: readonly ContentRef[], access: ContentAccess): void {
    const rows = refs.map(ref => this.assert(ref, access));
    for (const row of rows) destination.add(row.id);
  }
  /** Only the runtime may use a sealed file path, and only while its lease holds the file. */
  holdFile(scope: ContentLease, ref: ContentRef, access: ContentAccess): { path: string; size: number } {
    const row = this.assert(ref, access);
    scope.add(row.id);
    return { path: this.path(row.id), size: row.size };
  }
  /** Check and retain the complete batch before the first asynchronous wait; later reads do not borrow input draft lifetimes. */
  capture(refs: readonly ContentRef[], access: ContentAccess): CapturedContent {
    const scope = this.scope();
    try {
      this.retainRefs(scope, refs, access);
      return { reader: this.reader({ scope }), close: () => scope.close() };
    } catch (error) { void scope.close(); throw error; }
  }
  private readerAccess(reader: ContentReader | undefined, owner: string): ContentAccess {
    const access = reader && this.readers.get(reader.read);
    if (!access || access.owner !== owner)
      throw new PluginApiError("foreign_resource", "Use a content reader from the current plugin context.");
    return access;
  }
  captureReader(refs: readonly ContentRef[], reader: ContentReader | undefined, owner: string): CapturedContent {
    return this.capture(refs, this.readerAccess(reader, owner));
  }
  /** A retained conversation may return its own earlier files. Validate every new reference before adding any. */
  retain(destination: ContentLease, value: Json, reader: ContentReader | undefined, owner: string): void {
    const refs = contentReferences(value).filter(ref => !destination.refs.has(ref["$asterism.content"]));
    if (!refs.length) return;
    this.retainRefs(destination, refs, this.readerAccess(reader, owner));
  }
  /** Register roots within the owning transaction; access scopes supply session and object identities without passing them twice. */
  bind(access: ContentAccess & { sessionId: string }, root: { kind: "data" | "record"; id: string }, value: Json, reader?: ContentReader): void {
    const refs = contentReferences(value), sessionId = access.sessionId, objectId = access.objectId ?? "";
    const source = reader ? this.readerAccess(reader, access.owner ?? "") : access;
    for (const ref of refs) this.assert(ref, source);
    if (this.db.isTransaction === false) throw new Error("Content roots must be saved inside the owning transaction.");
    if (root.kind === "data") {
      for (const row of this.db.prepare("SELECT content_id FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = ? AND root_id = ?")
        .all(sessionId, objectId, root.kind, root.id) as { content_id: string }[]) this.candidates.add(row.content_id);
      this.db.prepare("DELETE FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = ? AND root_id = ?")
        .run(sessionId, objectId, root.kind, root.id);
    }
    // Record completion adds output dependencies without revoking the input's content roots.
    const insert = this.db.prepare("INSERT OR IGNORE INTO content_roots VALUES (?, ?, ?, ?, ?)");
    for (const ref of refs) insert.run(sessionId, objectId, root.kind, root.id, ref["$asterism.content"]);
    this.scheduleCollection();
  }
  async begin(scope: ContentLease): Promise<string> {
    scope.check();
    const id = randomUUID(), path = join(this.root, applicationStorage.temporaryContentDirectory, id);
    const upload = { id, scope, path, size: 0, hash: createHash("sha256"), tail: Promise.resolve(), sealed: false } as Upload;
    this.uploads.set(id, upload);
    try { upload.file = await open(path, "wx", 0o600); scope.check(); return id; }
    catch (error) { await upload.file?.close(); this.uploads.delete(id); rmSync(path, { force: true }); throw error; }
  }
  private upload(scope: ContentLease, id: string): Upload {
    scope.check(); const upload = this.uploads.get(id);
    if (!upload || upload.scope !== scope || upload.sealed) invalid("The upload is unavailable in this content scope.");
    return upload!;
  }
  write(scope: ContentLease, id: string, offset: number, data: Uint8Array): Promise<void> {
    const upload = this.upload(scope, id);
    const bytes = Uint8Array.from(data);
    const work = upload.tail.then(async () => {
      scope.check();
      if (upload.sealed || !Number.isSafeInteger(offset) || offset !== upload.size || bytes.byteLength > contentChunkSize)
        invalid("Invalid content chunk or upload offset.");
      const start = upload.size;
      upload.size += bytes.length;
      let written = 0;
      while (written < bytes.length) {
        const result = await upload.file.write(bytes, written, bytes.length - written, start + written);
        if (!result.bytesWritten) throw new Error("Content write made no progress.");
        written += result.bytesWritten;
      }
      upload.hash.update(bytes);
    });
    upload.tail = work; return scope.track(work);
  }
  seal(scope: ContentLease, id: string): Promise<ContentRef> {
    const upload = this.upload(scope, id);
    const work = upload.tail.then(async () => {
      scope.check(); if (upload.sealed) invalid("The upload is already sealed.");
      upload.sealed = true;
      await upload.file.sync(); await upload.file.close(); scope.check();
      const digest = upload.hash.digest("hex");
      const existing = this.db.prepare("SELECT id, size FROM contents WHERE digest = ?").get(digest) as Stored | undefined;
      const contentId = existing?.id ?? randomUUID();
      if (existing) {
        if (existing.size !== upload.size) throw new Error("Content digest collision.");
        rmSync(upload.path, { force: true });
      } else {
        renameSync(upload.path, this.path(contentId));
        try { this.db.prepare("INSERT INTO contents VALUES (?, ?, ?)").run(contentId, digest, upload.size); }
        catch (error) {
          this.candidates.add(contentId); this.scheduleCollection();
          throw error;
        }
      }
      scope.add(contentId); this.uploads.delete(id);
      return { "$asterism.content": contentId };
    });
    upload.tail = work; return scope.track(work);
  }
  async abort(scope: ContentLease, id: string): Promise<void> {
    const upload = this.uploads.get(id);
    if (!upload || upload.scope !== scope) return;
    await upload.tail.catch(() => {});
    await upload.file?.close().catch(() => {});
    try { rmSync(upload.path, { force: true }); }
    finally { this.uploads.delete(id); }
  }
  async abortScope(scope: ContentLease): Promise<void> {
    const results = await Promise.allSettled([...this.uploads.values()].filter(u => u.scope === scope).map(u => this.abort(scope, u.id)));
    for (const result of results) if (result.status === "rejected") console.error("Temporary content could not be removed.", result.reason);
  }
  private range(row: Stored, range: ContentRange = {}): { offset: number; length: number } {
    const offset = range.offset ?? 0, length = range.length ?? Math.max(0, row.size - offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > row.size || !Number.isSafeInteger(length) || length < 0) invalid("Invalid content read range.");
    return { offset, length: Math.min(length, row.size - offset) };
  }
  private async readBytes(row: Stored, offset: number, length: number): Promise<Uint8Array> {
    const file = await open(this.path(row.id), "r").catch(() => unavailable("The content file is unavailable."));
    try {
      if ((await file.stat()).size !== row.size) unavailable("The content file is damaged.");
      const bytes = new Uint8Array(length); let read = 0;
      while (read < length) {
        const result = await file.read(bytes, read, length - read, offset + read);
        if (!result.bytesRead) unavailable("The content file is incomplete.");
        read += result.bytesRead;
      }
      if (offset === 0 && length === row.size && createHash("sha256").update(bytes).digest("hex") !== row.digest) unavailable("The content file is damaged.");
      return bytes;
    } finally { await file.close(); }
  }
  reader(access: ContentAccess): ContentReader {
    const reader: ContentReader = {
      size: ref => this.assert(ref, access).size,
      read: (ref, range) => {
        const row = this.assert(ref, access), part = this.range(row, range);
        access.scope?.add(row.id);
        this.pin(row.id);
        const work = this.readBytes(row, part.offset, part.length).finally(() => this.unpin(row.id));
        return access.scope ? access.scope.track(work) : work;
      },
      open: (ref, range) => this.stream(ref, access, range),
    };
    this.readers.set(reader.read, access);
    return reader;
  }
  private async *stream(ref: ContentRef, access: ContentAccess, range?: ContentRange): AsyncIterable<Uint8Array> {
    const row = this.assert(ref, access), part = this.range(row, range); this.pin(row.id);
    access.scope?.add(row.id);
    let released = false;
    const release = () => { if (!released) { released = true; this.unpin(row.id); access.scope?.readers.delete(release); } };
    access.scope?.readers.add(release);
    const hash = part.offset === 0 && part.length === row.size ? createHash("sha256") : null;
    try {
      // A consumer with a known length can finish without asking the iterator for EOF.
      let last: Uint8Array | undefined;
      for (let position = 0; position < part.length; position += contentChunkSize) {
        access.check?.(); access.scope?.check();
        const work = this.readBytes(row, part.offset + position, Math.min(contentChunkSize, part.length - position));
        const bytes = await (access.scope ? access.scope.track(work) : work);
        hash?.update(bytes);
        if (position + bytes.length === part.length) last = bytes;
        else yield bytes;
      }
      if (hash && hash.digest("hex") !== row.digest) unavailable("The content file is damaged.");
      if (last) yield last;
    } finally { release(); }
  }
  writer(access: ContentAccess): ContentScope {
    return { ...this.reader(access), stage: source => {
      access.check?.(); const scope = access.scope;
      if (!scope) unavailable("Content staging requires an active preparation or execution.");
      scope!.check();
      const work = (async () => {
        const id = await this.begin(scope!); let offset = 0;
        try {
          const parts = source instanceof Uint8Array ? [source] : source;
          for await (const part of parts) {
            scope!.check();
            if (!(part instanceof Uint8Array)) invalid("Content sources must yield byte arrays.");
            for (let start = 0; start < part.length; start += contentChunkSize) {
              const chunk = part.subarray(start, start + contentChunkSize);
              await this.write(scope!, id, offset, chunk); offset += chunk.length;
            }
          }
          return await this.seal(scope!, id);
        } catch (error) { await this.abort(scope!, id); throw error; }
      })();
      return scope!.track(work);
    } };
  }
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([...this.leases.values()].map(scope => scope.close()));
    this.collect();
  }
}
