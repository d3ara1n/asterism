# Download files and open local reports through Web Access

Filed: 2026-12-21

Someone working through a browser should be able to download a large result without first collecting it in the workbench tab, and open a generated report with its neighboring styles, scripts and images without starting a server by hand. An HTML file may be either a download or an interactive document. The user's chosen action, not the extension, must decide which.

## Related plans

- [x] [Deliver stored files and resource references to the browser](archived/todo-2026-12-21-web-downloads.md)
- [x] [Preview a saved HTML directory in isolation](archived/todo-2026-12-10-web-access-html-preview.md)
- [ ] [Large attachments](epic-2026-12-21-large-attachments.md) supplies the content holds and pull-driven response transport.

## Boundaries

Use the current Web Access connection for lifetime and the existing login policy for the requesting browser. A download selects a single source. A preview serves a temporary read-only tree with an isolated execution origin and no directory index listing. Neither creates a permanent public link. Standalone storage, remote writes, synchronization and a separate file manager are outside this goal.

Keep desktop saving, the Electron preview protocol and generated renderer exports separate. Static HTML is not the offline widget shell. A network that cannot reach the additional preview port can still support source editing and downloads through the existing Web Access endpoint.

## Browser acceptance

The download and static preview implementations are complete. Typechecks, targeted tests, localization checks and the application build passed. The local probes used temporary loopback listeners and isolated files, not a real workbench session. Keep the epic open until the browser experience has been checked.

1. In Web Access, save a large attachment, a script output and a Directory file. Check the browser's filename, progress and actual destination, then cancel a download. A workbench notification should only report a request.
2. Open a saved HTML report with relative assets over direct HTTP. Verify that unsaved edits block the switch, the preview renders in the workbench and a new tab, and returning to Source reads the saved file. Close the preview and reload the other tab to check that new reads stop.
3. Check a client on another device with password protection enabled. Confirm that source editing and downloads remain usable where the extra preview port is unreachable. Desktop should still use its own preview protocol and save dialog.

The [user guide](../docs/manual/using/resources/files-and-notes.md#preview-a-saved-html-report) describes the direct HTTP and network requirements. HTTPS proxy and IPv6-literal preview, Web widgets, resumable downloads and streaming of renderer-generated exports are not acceptance criteria for this epic.
