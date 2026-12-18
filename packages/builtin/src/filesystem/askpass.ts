import { randomUUID } from "node:crypto";
import { Agent, builtin } from "@asterism-app/builtin-api/contracts";
import { implementChannel, implementHelper, type BindHelper, type HelperPeer, type ObjectChannel, type ResourceRef } from "@asterism-app/sdk/runtime";
import { Directory } from "./contract.ts";
import { PasswordPrompt, type PasswordReply, type PasswordRequest } from "./askpass-contract.ts";

const callback = builtin.name("directory.askpass");
type Prompt = ObjectChannel<PasswordReply, PasswordRequest | null>;
type Execution = { directory: ResourceRef; caller: ResourceRef; command: string; leader: number; lifetime: AbortSignal };
type Pending = { caller: ResourceRef; request: PasswordRequest; finish(password: string | null): void };
const same = (a: ResourceRef, b: ResourceRef) => a.sessionId === b.sessionId && a.id === b.id && a.kind === b.kind;

/** The route is inherited by arbitrary children. It identifies an execution, not a password recipient. */
export function isSudoPeer(peer: HelperPeer, leader: number): boolean {
  return peer.sessionLeader === leader && peer.parentUid === 0 && peer.parentExecutable === "/usr/bin/sudo";
}

export function createAskpass(bind: BindHelper) {
  const directories = new Map<string, Map<string, Execution>>();
  const waiting = new Set<Pending>();
  const views = new Set<Prompt>();
  const first = (ref: ResourceRef) => {
    for (const item of waiting) if (same(item.caller, ref)) return item;
  };
  const notify = (caller: ResourceRef) => {
    const current = first(caller)?.request ?? null;
    for (const view of views) if (same(view.object.ref, caller)) view.send(current);
  };
  return {
    /** Register only after spawn. Foreground exit revokes inherited routes even if a background child survives. */
    prepare(directory: ResourceRef, caller: ResourceRef, command: string) {
      if (caller.kind !== Agent.kind || (process.platform !== "darwin" && process.platform !== "linux")) return;
      const token = randomUUID();
      const route = bind(callback, directory, token);
      if (!route) return;
      return {
        env: { ...route.env, SUDO_ASKPASS: route.executable },
        onSpawn(leader: number, lifetime: AbortSignal) {
          const active = directories.get(directory.id) ?? new Map<string, Execution>();
          directories.set(directory.id, active);
          active.set(token, { directory, caller, command, leader, lifetime });
          lifetime.addEventListener("abort", () => {
            active.delete(token);
            if (!active.size) directories.delete(directory.id);
          }, { once: true });
        },
      };
    },
    callback: implementHelper(callback, async ({ context, peer }, { object, signal }) => {
      const execution = directories.get(object.ref.id)?.get(context);
      if (!execution || object.ref.kind !== Directory.kind || !same(execution.directory, object.ref) ||
          !isSudoPeer(peer, execution.leader)) return null;
      const { caller, command, lifetime } = execution;
      const end = AbortSignal.any([signal, lifetime]);
      end.throwIfAborted();
      return new Promise<string | null>(resolve => {
        const cancel = () => pending.finish(null);
        const pending: Pending = {
          caller, request: { id: randomUUID(), command },
          finish(password) {
            if (!waiting.delete(pending)) return;
            end.removeEventListener("abort", cancel);
            resolve(password === null ? null : `${password}\n`);
            notify(caller);
          },
        };
        waiting.add(pending);
        end.addEventListener("abort", cancel, { once: true });
        notify(caller);
      });
    }),
    channel: { ...implementChannel(PasswordPrompt, view => {
      const ref = view.object.ref;
      if (ref.kind !== Agent.kind) { view.close(); return; }
      views.add(view);
      view.signal.addEventListener("abort", () => views.delete(view), { once: true });
      view.onMessage(reply => {
        const item = first(ref);
        if (!item || item.request.id !== reply?.id) return;
        if (reply.password === null || (typeof reply.password === "string" && !/[\r\n\0]/u.test(reply.password)))
          item.finish(reply.password);
      });
      view.send(first(ref)?.request ?? null);
    }), desktopOnly: true },
  };
}
