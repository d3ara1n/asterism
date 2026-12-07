# Web Server Authentication and Remote Directory Browser

Follow-up work deferred from the initial optional Web Server implementation (HTTP + WebSocket gateway for browser access to a running Asterism desktop backend).

## 1. Web Server Authentication

The initial Web Server relies on user-chosen bind addresses (loopback, trusted LAN, or private VPN such as Tailscale) without built-in authentication. Before recommending broader network exposure, add host-side access control:

- Generate a server-owned secret/pairing code or one-time QR pairing link in the desktop Web Server settings.
- Exchange pairing credentials for an `HttpOnly`, `SameSite=Strict` session cookie (or bearer token) validated on every HTTP route and WebSocket upgrade (`/_asterism/ws`).
- Support listing and revoking active paired browser sessions from desktop settings, plus explicit token rotation.

## 2. Remote Server Directory Browser Dialog

In browser sessions, native Electron `dialog.showOpenDialog` (`pickDirectory`) is unavailable and the Browse button is hidden; users currently type absolute server paths manually when creating Directory or Terminal resources or adding local plugin directories.

- Add a host-owned directory listing endpoint/command (scoped to listing subdirectories and validating path existence on the host machine, starting from the user's home directory or an initial path).
- Present an in-app directory browser dialog in the Web frontend (replacing `pickDirectory` when running in a browser) so remote developers can navigate the dev machine's filesystem without leaving the browser.
- Expose the same dialog through `RendererApplicationServices.pickDirectory` so built-in Directory/Terminal creation and third-party plugins automatically gain remote directory browsing without plugin changes.
