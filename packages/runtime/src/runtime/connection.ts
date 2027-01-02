import { PluginApiError } from "@asterism-app/sdk/runtime";
import type { ChannelValue } from "@asterism-app/sdk/contracts";
import { connectionServices, type ChannelControl, type ConnectionPort, type RendererFrame, type RuntimeFrame } from "../shared/connection.ts";
import type { DownloadSource, MediaSource } from "../shared/media.ts";
import type { RasterRenderer } from "../shared/raster.ts";
import { eventControlSchema } from "../shared/plugin-events.ts";
import { callControlSchema } from "../shared/plugin-calls.ts";
import type { SessionChanged } from "../shared/session.ts";
import type { ChannelRegistry, OpenedChannel } from "../plugins/channels.ts";
import { EventPeer } from "./event-peer.ts";
import { CallPeer } from "./call-peer.ts";
import { ContentTransferService } from "./content-transfer.ts";
import { serve } from "./dispatch.ts";
import type { ApplicationService } from "./service.ts";

/** Channel table for one direct renderer connection; renderer-assigned numbers are valid only within this connection. */
class ChannelPeer {
  private readonly open = new Map<number, OpenedChannel>();
  constructor(private readonly registry: ChannelRegistry, private readonly send: (frame: RuntimeFrame) => void) {}
  receive(control: ChannelControl) {
    if (control.type === "message") { this.open.get(control.id)?.receive(control.data); return; }
    if (control.type === "close") {
      const channel = this.open.get(control.id);
      this.open.delete(control.id);
      channel?.close({ reason: "closed" });
      return;
    }
    if (this.open.has(control.id)) return;
    const id = control.id;
    try {
      this.open.set(id, this.registry.connect(control.contract, control.object, {
        deliver: data => this.send({ kind: "channels", frame: { type: "message", id, data } }),
        ended: end => { if (this.open.delete(id)) this.send({ kind: "channels", frame: { type: "closed", id, end } }); },
      }));
    } catch (error) {
      this.send({ kind: "channels", frame: { type: "closed", id, end: { reason: "unavailable",
        message: error instanceof PluginApiError ? error.message : "The channel could not be opened." } } });
    }
  }
  close() {
    const channels = [...this.open.values()];
    this.open.clear();
    for (const channel of channels) channel.close({ reason: "disconnected" });
  }
}

function channelControl(raw: unknown): ChannelControl | null {
  if (typeof raw !== "object" || raw === null) return null;
  const control = raw as Record<string, unknown>;
  if (typeof control.id !== "number" || !Number.isSafeInteger(control.id)) return null;
  if (control.type === "message") return "data" in control ? { type: "message", id: control.id, data: control.data as ChannelValue } : null;
  if (control.type === "close") return { type: "close", id: control.id };
  if (control.type !== "open" || typeof control.contract !== "string") return null;
  const object = control.object as Record<string, unknown> | null | undefined;
  if (!object || typeof object.sessionId !== "string" || typeof object.id !== "string" || typeof object.kind !== "string") return null;
  return { type: "open", id: control.id, contract: control.contract, object: { sessionId: object.sessionId, id: object.id, kind: object.kind } };
}

/** An empty roster clears the island directory; an omitted roster leaves it alone. */
function catalogFrame(event: Extract<SessionChanged, { kind: "session.snapshot" | "session.changed" }>): RuntimeFrame {
  const workbench = event.kind === "session.snapshot" ? event.data.workbench : event.workbench;
  const objects = workbench?.objects.filter(object => !object.retiring).map(({ id, kind, title }) => ({ id, kind, title }));
  return { kind: "session", event: { kind: "session.catalog", sessionId: event.sessionId, origin: event.kind,
    ...(objects ? { objects } : {}) } };
}

/** Direct renderer connection: validate domain structures once at entry; trusted task processes construct push frames without revalidating each frame. */
export class RendererConnection {
  private readonly events: EventPeer;
  private readonly calls: CallPeer;
  private readonly channels: ChannelPeer;
  private readonly content: ContentTransferService;
  private readonly lifetime = new AbortController();
  private readonly watchOwner = { active: true };
  constructor(private readonly service: ApplicationService, private readonly port: ConnectionPort<RendererFrame, RuntimeFrame>,
    private readonly onClosed: () => void = () => {}, connectionId?: string, render?: RasterRenderer) {
    this.events = new EventPeer(service.sessions.events, frame => this.send({ kind: "events", frame }));
    this.calls = new CallPeer(service.sessions.calls, frame => this.send({ kind: "calls", frame }), service.sessions.entries);
    this.channels = new ChannelPeer(service.sessions.channels, frame => this.send(frame));
    this.content = new ContentTransferService(service.sessions, connectionId, render);
    port.onMessage(frame => this.receive(frame));
  }
  mediaSource(id: string): MediaSource | undefined { return this.content.mediaSource(id); }
  takeDownload(id: string): DownloadSource | undefined { return this.content.takeDownload(id); }
  send(frame: RuntimeFrame) {
    if (this.lifetime.signal.aborted) return;
    try { this.port.post(frame); } catch { this.close(); }
  }
  /** All watchers share one live patch baseline, including when another page opens the session. */
  static broadcastSession(connections: Iterable<RendererConnection>, event: SessionChanged) {
    const full: RuntimeFrame = { kind: "session", event };
    let catalog: RuntimeFrame | undefined;
    for (const connection of connections) {
      if (event.kind === "session.snapshot" || event.kind === "session.changed" || event.kind === "session.progress") {
        if (!connection.service.sessions.isWatching(event.sessionId, connection.watchOwner)) {
          if (event.kind !== "session.progress") connection.send(catalog ??= catalogFrame(event));
          continue;
        }
      }
      connection.send(full);
    }
  }
  private receive(raw: unknown) {
    if (this.lifetime.signal.aborted || typeof raw !== "object" || raw === null) return;
    const frame = raw as Record<string, unknown>;
    if (frame.kind === "channels") { const control = channelControl(frame.control); if (control) this.channels.receive(control); return; }
    if (frame.kind === "request") {
      const { id, service } = frame;
      if (typeof id !== "number" || !connectionServices.includes(service as never)) return;
      void serve(this.service, service as never, frame.command, {
        watchOwner: this.watchOwner, content: this.content, signal: this.lifetime.signal,
      }).then(result => this.send({ kind: "response", id, result }));
      return;
    }
    if (frame.kind === "events") { const parsed = eventControlSchema.safeParse(frame.control); if (parsed.success) this.events.receive(parsed.data); return; }
    if (frame.kind === "calls") { const parsed = callControlSchema.safeParse(frame.control); if (parsed.success) this.calls.receive(parsed.data); }
  }
  /** A renderer reload also releases unsaved authorizations and staged content. */
  close() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.watchOwner.active = false;
    this.service.sessions.releaseWatches(this.watchOwner);
    this.events.close(); this.calls.close(); this.channels.close();
    void this.content.close().catch(() => {});
    try { this.port.close(); } catch { /* The port is closed. */ }
    this.onClosed();
  }
}
