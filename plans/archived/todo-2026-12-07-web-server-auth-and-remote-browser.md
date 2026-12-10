# Web Server Authentication

Follow-up work deferred from the initial optional Web Server implementation (HTTP + WebSocket gateway for browser access to a running Asterism desktop backend).

## Web Server Authentication

The initial Web Server relies on user-chosen bind addresses (loopback, trusted LAN, or private VPN such as Tailscale) without built-in authentication. Before recommending broader network exposure, add host-side access control:

- Generate a server-owned secret/pairing code or one-time QR pairing link in the desktop Web Server settings.
- Exchange pairing credentials for an `HttpOnly`, `SameSite=Strict` session cookie (or bearer token) validated on every HTTP route and WebSocket upgrade (`/_asterism/ws`).
- Support listing and revoking active paired browser sessions from desktop settings, plus explicit token rotation.
