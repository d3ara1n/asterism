# Web Access isolated HTML preview

## Context

Desktop Asterism exposes `RendererApplicationServices.htmlPreview` (`capabilities.htmlPreview === true`) via the Electron custom protocol `asterism-preview://`, which gives disk HTML previews a dedicated cross-origin token origin (`asterism-preview://dir-<token>`) and inline widgets an isolated offline sandbox frame (`asterism-preview://sandbox/frame.html`).

The Web Access workbench and its trusted scripts use one origin. Running local HTML there with `allow-scripts allow-same-origin` would share the workbench's execution origin. A separate port isolates DOM and storage, but cookies are not port-specific.

## Outcome

`directoryPreview` is independent of the combined desktop `htmlPreview` service. On direct HTTP by DNS name or IPv4, choosing Preview starts one read-only listener per mount on the Web Access bind interface. A random prefix scopes relative assets. The WebSocket owns the listener, the current login policy applies to each request, and another tab can open the same temporary URL. The workbench frame policy is limited to the preview namespace on the browser-facing host. Read [the gateway design](../../docs/development/architecture.md) and [the user-facing limits](../../docs/manual/using/resources/files-and-notes.md#preview-a-saved-html-report).

The offline widget shell is a separate capability, not enabled by serving a directory. HTTPS proxy deployments and IPv6 literals do not expose the temporary-port service. A future deployment that needs those cases should evaluate a dedicated preview origin and credential policy rather than serving active documents on the workbench origin.

## Evidence and next check

Tests exercised two simultaneous listener origins, login matching, relative module reads, path resolution including index symlinks, revocation signals and cancellation during opening. A probe through the renderer's actual mount client and an isolated gateway fetched an HTML entry and its module, then disposed the mount. A local proxy returned HTTP 502 for a closed port, so the login test observes the mount's abort signal rather than relying on a particular network error. Browser enforcement of frame policy, script execution, real-device reachability and the Source/Preview interactions remain [manual acceptance](../epic-2026-12-21-web-file-delivery.md#browser-acceptance).
