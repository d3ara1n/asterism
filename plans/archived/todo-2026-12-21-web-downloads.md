# Deliver stored files and resource references to the browser

Filed: 2026-12-21

Existing media URLs serve limited viewer types and can be read repeatedly. Saving a file requires neither a viewer nor a previewable type. Start from the original content reader or resource address. Keep arbitrary renderer-generated streams on their existing save contract.

## Outcome

`files.deliver` routes stored and referenced files to a one-use browser GET or native desktop save. Unclaimed addresses expire in 60 seconds. Interruption requires a new request; the owner must stay connected. See [browser downloads](../../docs/development/content.md#browser-downloads).

Runtime, response-port and gateway tests covered ownership, lazy opening, missing versus empty content, oversized provider chunks, encoded names, first-read cancellation and login matching. A local Web Access probe delivered an unknown-length 256 MiB generated source through the download port adapter using Node message channels. Only one 1 MiB block had been produced when the client received headers. The client received all 268,435,456 bytes and the source closed. This exercised the server transport with a test source, not a browser download prompt or desktop file dialog. [Manual checks](../epic-2026-12-21-web-file-delivery.md#browser-acceptance) remain open.

## Acceptance

- Message attachments, script outputs and resource location actions request a download through the browser on Web Access. No file body crosses the renderer business channel for these actions. Desktop still observes native save completion and cancellation.
- The live connection owns a temporary single-use GET. The response forces attachment disposition, preserves a suggested Unicode filename and does not interpret an HTML download as a page. A missing source must not become an empty successful file.
- Retain immutable content independently. Open provider references only on consumption, allow unknown lengths, respect downstream demand and cancel outstanding work on disconnect. An unclaimed request must not pin content indefinitely.
- Check a large file, an empty file, a changing provider, a missing source, interrupted responses and the login boundary. Keep browser download-manager behavior for manual acceptance.
