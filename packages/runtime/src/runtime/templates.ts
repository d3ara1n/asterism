import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { SessionDataStore } from "../session/data.ts";
import { requireFolder } from "../session/folders.ts";
import { folderColumnSql } from "../session/schema.ts";
import { SessionError, type SessionTree } from "../session/tree.ts";
import { templateDataSchema, type TemplateSummary, type TemplateData } from "../shared/templates.ts";
import { templateMessages } from "../shared/template-messages.ts";
import { objectIslandId } from "../shared/workbench.ts";
import type { SessionWorkbench } from "./workbench.ts";
import type { ContentStore } from "./content-store.ts";
import type { ResourceRegistry } from "../resources/registry.ts";
import { createResourceId } from "../resources/id.ts";

/** Time a session was last started from the template; null until the first start. */
export const templateLastUsedColumnSql = "last_used_at TEXT";
export const templateSchemaSql = `
  CREATE TABLE templates (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, data_json TEXT NOT NULL, ${folderColumnSql}, ${templateLastUsedColumnSql}
  ) STRICT;
`;

/** Templates save independent data; catalog reads and saves do not construct resource instances. Callers supply write transactions. */
export class TemplateStore {
  private readonly data: SessionDataStore;
  constructor(private readonly db: DatabaseSync, private readonly tree: SessionTree,
    private readonly workbench: SessionWorkbench, private readonly content: ContentStore,
    private readonly resources: ResourceRegistry) {
    this.data = new SessionDataStore(db);
  }
  list(): TemplateSummary[] {
    const rows = this.db.prepare(`SELECT id, title, created_at AS createdAt, folder_id AS folderId, last_used_at AS lastUsedAt,
      (SELECT json_group_array(json_object('id', json_extract(value, '$.id'),
        'kind', json_extract(value, '$.kind'), 'title', json_extract(value, '$.title')))
        FROM json_each(templates.data_json, '$.objects')) AS objects
      FROM templates ORDER BY created_at DESC, rowid DESC`).all() as
      { id: string; title: string; createdAt: string; folderId: string | null; lastUsedAt: string | null; objects: string }[];
    return rows.map(row => {
      const objects = JSON.parse(row.objects) as { id: string; kind: string; title: string | null }[];
      return { ...row, objects: objects.map(({ id, kind, title }) => ({
        id, kind, ...(!this.resources.template(kind)?.createTitle && title !== null ? { title } : {}),
      })) };
    });
  }
  source(sessionId: string) {
    return this.tree.workbench(sessionId).objects.filter(object => this.resources.template(object.kind))
      .map(({ id, kind, title }) => ({ id, kind, title }));
  }
  save(sessionId: string, title: string, objectIds: readonly string[], folderId: string | null): string {
    requireFolder(this.db, folderId);
    const value = this.capture(sessionId, objectIds);
    const id = randomUUID();
    this.db.prepare("INSERT INTO templates (id, title, created_at, data_json, folder_id) VALUES (?, ?, ?, ?, ?)").run(id, title, new Date().toISOString(), JSON.stringify(value), folderId);
    this.bindContent(id, sessionId, value);
    return id;
  }
  replace(id: string, sessionId: string, objectIds: readonly string[]): void {
    if (!this.db.prepare("SELECT 1 FROM templates WHERE id = ?").get(id))
      throw new SessionError("not_found", "Template not found.", templateMessages.notFound);
    const value = this.capture(sessionId, objectIds);
    this.db.prepare("UPDATE templates SET data_json = ? WHERE id = ?").run(JSON.stringify(value), id);
    this.content.releaseTemplate(id);
    this.bindContent(id, sessionId, value);
  }
  private capture(sessionId: string, objectIds: readonly string[]): TemplateData {
    const state = this.tree.workbench(sessionId);
    const selected = new Set(objectIds);
    const objects = state.objects.filter(object => selected.has(object.id));
    if (objects.length !== selected.size)
      throw new SessionError("not_found", "A selected template object is no longer present.", templateMessages.sourceChanged);
    const layout = this.workbench.layout(sessionId);
    const focused = layout.islands.find(island => island.id === layout.focusedIslandId)?.view;
    const islands = layout.islands.flatMap(island => island.view.kind === "object" && selected.has(island.view.objectId)
      ? [{ objectId: island.view.objectId, size: island.size }] : []);
    return {
      objects: objects.map(object => {
        const template = this.resources.template(object.kind);
        const contracts = new Set(template?.current.map(contract => contract.id));
        const current = this.data.entries(sessionId, object.id).filter(entry => contracts.has(entry.contract));
        const data = this.resources.captureTemplate(object);
        this.resources.validateTemplate(object.kind, data, current);
        return { id: object.id, kind: object.kind, ...(!template?.createTitle ? { title: object.title } : {}), data, current };
      }),
      links: state.links.filter(link => selected.has(link.receiverId) && selected.has(link.resourceId)),
      views: layout.views.filter(view => selected.has(view.objectId)),
      islands,
      focusedObjectId: focused?.kind === "object" && selected.has(focused.objectId) ? focused.objectId : null,
      canvasVisible: islands.length > 0 ? layout.canvasVisible : true,
    };
  }
  private bindContent(id: string, sessionId: string, value: TemplateData): void {
    const recordIds = new Set(this.tree.view(sessionId).timelineIds());
    for (const object of value.objects)
      this.content.bindTemplate(id, { sessionId, objectId: object.id, recordIds }, { data: object.data, current: object.current });
  }
  instantiate(templateId: string, sessionId: string, progress: (stage: string) => void): void {
    const row = this.db.prepare("SELECT title, data_json, folder_id FROM templates WHERE id = ?").get(templateId) as
      { title: string; data_json: string; folder_id: string | null } | undefined;
    if (!row) throw new SessionError("not_found", "Template not found.");
    const value = templateDataSchema.parse(JSON.parse(row.data_json));
    for (const object of value.objects) this.resources.validateTemplate(object.kind, object.data, object.current);
    progress("validated");
    const identities = new Map(value.objects.map(object => [object.id, createResourceId()]));
    // New sessions land in the template's folder; the foreign key keeps a deleted folder from lingering here.
    this.tree.create(row.title, sessionId, row.folder_id);
    for (const object of value.objects) {
      const id = identities.get(object.id)!;
      const title = this.resources.template(object.kind)?.createTitle?.() ?? object.title;
      if (title === undefined)
        throw new SessionError("invalid_request", `Template resource ${object.kind} has no saved title or title generator.`, templateMessages.invalidData);
      for (const entry of object.current) {
        this.content.bind({ sessionId, objectId: id, templateId }, { kind: "data", id: entry.contract }, entry.data);
        this.data.set(sessionId, id, entry.contract, entry.data);
      }
      this.workbench.insert(sessionId, { id, kind: object.kind, title, data: object.data },
        value.views.find(view => view.objectId === object.id)?.position ?? this.workbench.placement(sessionId, object.kind), { templateId });
    }
    progress("objects-restored");
    for (const view of value.views) this.workbench.mutate({
      type: "view.set", sessionId, ...view, objectId: identities.get(view.objectId)!,
    });
    // Map the template's focus to the new session's island identity, not the source island's instance ID.
    const focusedIsland = value.islands.find(island => island.objectId === value.focusedObjectId);
    this.workbench.mutate({
      type: "islands.set", sessionId,
      focusedIslandId: focusedIsland ? objectIslandId(identities.get(focusedIsland.objectId)!) : null,
      canvasVisible: value.islands.length > 0 ? value.canvasVisible : true,
      islands: value.islands.map(island => {
        const objectId = identities.get(island.objectId)!;
        return { id: objectIslandId(objectId), owner: null, size: island.size, view: { kind: "object", objectId } };
      }),
    });
    progress("layout-restored");
    for (const link of value.links) this.workbench.mutate({
      type: "link.set", sessionId, linked: true,
      receiverId: identities.get(link.receiverId)!, resourceId: identities.get(link.resourceId)!,
    });
    // Written inside the creation transaction, so a failed start leaves the previous use time.
    this.db.prepare("UPDATE templates SET last_used_at = ? WHERE id = ?").run(new Date().toISOString(), templateId);
    progress("writes-prepared");
  }
  rename(id: string, title: string): void {
    const result = this.db.prepare("UPDATE templates SET title = ? WHERE id = ?").run(title, id);
    if (!result.changes) throw new SessionError("not_found", "Template not found.");
  }
  delete(id: string): void {
    this.content.releaseTemplate(id);
    this.db.prepare("DELETE FROM templates WHERE id = ?").run(id);
  }
}
