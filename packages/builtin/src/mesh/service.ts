import { nanoid } from "nanoid";
import { Agent } from "@asterism-app/builtin-api/contracts";
import { agentServices } from "@asterism-app/builtin-api/runtime";
import { PluginApiError, type ObjectReader, type PluginContext, type ToolCaller } from "@asterism-app/sdk/runtime";
import { Mesh, MeshConnectionSettings, MeshProfiles, MeshSelection, type MeshCardData, type MeshChannel, type MeshTarget } from "./contract.ts";
import { allocationSchema, memberKey, reconcileMembers, type Allocations, type Member, type Membership } from "./members.ts";

export interface MeshAccess {
  channel: MeshChannel;
  members: readonly Member[];
}

/** Shared channel directory and durable name allocations; membership is derived from current session links. */
export class MeshService {
  private readonly db;
  private allocations: Allocations;
  private members: Member[] = [];
  private views = new Map<string, string>();
  private readonly detached = new Set<string>();

  constructor(private readonly plugin: PluginContext) {
    this.db = plugin.db();
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS mesh_channels (id TEXT PRIMARY KEY, title TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_numbering (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), data TEXT NOT NULL);
    `);
    const row = this.db.prepare("SELECT data FROM mesh_numbering WHERE singleton = 1").get();
    this.allocations = row ? allocationSchema.parse(JSON.parse(String(row.data))) : [];
  }

  channels(): MeshChannel[] {
    return this.db.prepare("SELECT id, title FROM mesh_channels ORDER BY rowid").all()
      .map(row => ({ id: String(row.id), title: String(row.title) }));
  }
  channel(object: ObjectReader, channels = this.channels()) {
    const channelId = object.get(MeshSelection)?.channelId;
    return channels.find(channel => channel.id === channelId) ?? null;
  }
  allowAgentSwitch(object: ObjectReader): boolean {
    return object.get(MeshConnectionSettings)?.allowAgentSwitch ?? false;
  }
  findChannel(id: string) {
    return this.channels().find(channel => channel.id === id);
  }
  requireChannel(id: string): MeshChannel {
    const channel = this.findChannel(id);
    if (!channel) throw new PluginApiError("not_found", "The Mesh channel is unavailable.");
    return channel;
  }
  createChannel(title: string): MeshChannel {
    const id = nanoid();
    this.db.prepare("INSERT INTO mesh_channels VALUES (?, ?)").run(id, title);
    return { id, title };
  }
  renameChannel(id: string, title: string): void {
    this.requireChannel(id);
    this.db.prepare("UPDATE mesh_channels SET title = ? WHERE id = ?").run(title, id);
    this.refresh();
  }
  deleteChannel(id: string): void {
    const { changes } = this.db.prepare("DELETE FROM mesh_channels WHERE id = ?").run(id);
    if (!changes) throw new PluginApiError("not_found", "The Mesh channel is unavailable.");
    this.refresh();
  }
  attach(id: string): void { this.detached.delete(id); this.refresh(); }
  detach(id: string): void { this.detached.add(id); this.refresh(); }
  view(object: ObjectReader): MeshCardData {
    const channels = this.channels();
    return { channelId: this.channel(object, channels)?.id ?? null, allowAgentSwitch: this.allowAgentSwitch(object),
      channels: channels.map(channel => ({ ...channel, agents: this.members.filter(member => member.channelId === channel.id).length })) };
  }

  refresh(): void {
    if (this.plugin.lifetime.signal.aborted) return;
    const sources: Membership[] = [], meshes: ObjectReader[] = [];
    const channelIds = new Set(this.channels().map(channel => channel.id));
    for (const session of this.plugin.sessions.list({ lifecycles: ["active"] })) {
      const snapshot = this.plugin.session(session.id).snapshot();
      for (const resource of snapshot.resources.all()) {
        if (resource.ref.kind !== Mesh.kind || this.detached.has(resource.ref.id)) continue;
        const object = this.plugin.object(session.id, Mesh, resource.ref.id);
        meshes.push(object);
        const channelId = object.get(MeshSelection)?.channelId;
        // Missing or deleted selections have no membership, even when old resources are reattached.
        if (!channelId || !channelIds.has(channelId)) continue;
        const profiles = object.get(MeshProfiles);
        for (const agent of snapshot.resources.linkedTo(resource.ref)) {
          if (agent.ref.kind !== Agent.kind) continue;
          sources.push({ channelId, mesh: resource.ref, ref: agent.ref, title: agent.title,
            type: agentServices(this.plugin).describe(agent.ref).type, description: profiles?.[memberKey(agent.ref)] ?? "" });
        }
      }
    }
    const next = reconcileMembers(this.allocations, sources);
    const encoded = JSON.stringify(next.allocations);
    if (encoded !== JSON.stringify(this.allocations)) {
      this.db.prepare("INSERT INTO mesh_numbering VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET data = excluded.data").run(encoded);
      this.allocations = next.allocations;
    }
    this.members = next.members;
    const views = new Map<string, string>();
    for (const object of meshes) {
      const value = JSON.stringify(this.view(object));
      views.set(object.ref.id, value);
      if (this.views.get(object.ref.id) !== value) this.plugin.object(object.ref.sessionId, Mesh, object.ref.id).invalidate();
    }
    this.views = views;
  }

  capture(object: ObjectReader): MeshAccess | null {
    this.refresh();
    const channel = this.channel(object);
    if (!channel) return null;
    return { channel, members: structuredClone(this.members.filter(member => member.channelId === channel.id)) };
  }
  resolve(access: MeshAccess, target: MeshTarget): Member | undefined {
    return access.members.find(member => member.profile.title === target.title && member.profile.id === (target.id ?? 0));
  }
  profile(member: Member) {
    return { ...member.profile, descriptions: [...new Set(member.meshes.map(ref =>
      this.plugin.object(ref.sessionId, Mesh, ref.id).get(MeshProfiles)?.[memberKey(member.ref)] ?? "").filter(Boolean))] };
  }
  address(object: ObjectReader, caller: ToolCaller, access: MeshAccess) {
    const member = access.members.find(member => memberKey(member.ref) === memberKey(caller.ref));
    return {
      id: member?.profile.id ?? null,
      published: member?.meshes.some(mesh => memberKey(mesh) === memberKey(object.ref)) ?? false,
    };
  }
  ownProfile(object: ObjectReader, caller: ToolCaller, access: MeshAccess) {
    const description = object.get(MeshProfiles)?.[memberKey(caller.ref)] ?? "";
    return { title: caller.title, ...this.address(object, caller, access), type: agentServices(this.plugin).describe(caller.ref).type,
      descriptions: description ? [description] : [] };
  }
}
