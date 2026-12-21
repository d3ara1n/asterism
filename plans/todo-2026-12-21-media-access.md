# Give viewers scoped, seekable access to original content

Filed: 2026-12-21

**Next: native acceptance.** The [media delivery design](archived/ref-2026-12-21-media-delivery.md) is implemented for stored audio and video and inspected images. Both adapters use the same range planner and per-request pull protocol. The [acceptance record](todo-2026-12-21-large-attachment-acceptance.md) covers Web seeking with FFmpeg and the remaining Electron and browser checks. Image and PDF references can now use a temporary snapshot. No download redesign or persistence change is part of this proof.

## Starting points

`packages/runtime/src/runtime/content-store.ts` already provides size, range reads, independent capture and release for immutable content. `content-transfer.ts` resolves access from a draft scope or an object on the current session path. The renderer can request ranges through `src/renderer/features/creation/content.ts`; this does not give a native player a seekable source. A resource `FileRef` is an address resolved by its provider. `file.open` currently promises sequential bytes, not stable length, identity or random access.

## Delivery boundaries

1. One owner defines the renderer source contract, its real consumer and the internal connection control messages. Establish independent viewer holds, cancellation and teardown in the runtime. Verify the lifetime independently of the transport.
2. Implement one response planner and pull-driven range reader. The Electron and Web adapters can then be assigned separately against the agreed contract. Keep file bytes off the renderer business channel.
3. Exercise both adapters from native video controls in the draft island. Inspect actual range reads and behavior on disconnect before extending to other consumers. Keep sequential-only or mutable providers separate until their snapshot behavior is agreed.

Keep host and SDK capabilities independent of the Agent plugin. List any public API, persistence, dependency or externally visible change separately. Preserve existing content visibility and storage ownership. Document the approved contract in the owning engineering and SDK documentation.

## Evidence for acceptance

Exercise a real range consumer on both transports. Check delivered byte slices and lengths, including an end-of-file request and an unsatisfiable range. Show that a cancelled read stops source work, a second seek still works, the wrong runtime connection cannot resolve a handle, and a closed viewer neither retains the content nor admits new reads. Check Web session matching separately from URL sharing within one login. Include the result for each supported source kind; mark untested transport behavior explicitly.
