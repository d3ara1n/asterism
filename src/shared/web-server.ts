import { z } from "zod";
import { coreChannel } from "./core.ts";

export const webServerGetChannel = coreChannel("web-server.get");
export const webServerSetChannel = coreChannel("web-server.set");
export const webServerDisconnectChannel = coreChannel("web-server.disconnect");
export const webServerSetPasswordChannel = coreChannel("web-server.set-password");
export const webServerClearPasswordChannel = coreChannel("web-server.clear-password");
export const webServerRevokeSessionChannel = coreChannel("web-server.revoke-session");
export const webServerRevokeAllSessionsChannel = coreChannel("web-server.revoke-all-sessions");
export const webServerChangedChannel = coreChannel("web-server.changed");

export const webAuthRevokedCloseCode = 4401;
export const webServerPasswordMinLength = 8;
export const webServerPasswordMaxLength = 256;

export const webAuthPaths = {
  page: "/_asterism/auth",
  login: "/_asterism/auth/login",
  logout: "/_asterism/auth/logout",
  status: "/_asterism/auth/status",
} as const;

const ipv4Segment = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const ipv4Pattern = new RegExp(`^${ipv4Segment}(?:\\.${ipv4Segment}){3}$`);
const hostnamePattern = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?))*$/;

function isValidIpv6(value: string): boolean {
  if (!value.includes(":") || /[^0-9a-fA-F:.]/.test(value)) return false;
  try {
    const url = new URL(`http://[${value}]/`);
    return url.hostname.startsWith("[") && url.hostname.endsWith("]");
  } catch {
    return false;
  }
}

/** Normalize and validate a TCP bind host (IPv4, IPv6 with or without brackets, or plain hostname). */
export function normalizeBindHost(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 255) return null;
  if (/[\s/?#@]/.test(trimmed) || trimmed.includes("://")) return null;
  const unwrapped = trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  if (!unwrapped) return null;
  if (ipv4Pattern.test(unwrapped) || isValidIpv6(unwrapped)) return unwrapped;
  if (unwrapped.includes(":")) return null;
  if (/^\d+(?:\.\d+)*$/.test(unwrapped)) return null;
  return hostnamePattern.test(unwrapped) ? unwrapped : null;
}

export function formatServerUrl(host: string, port: number): string {
  const authority = host.includes(":") ? `[${host}]` : host;
  return `http://${authority}:${port}`;
}

/** Whether a normalized bind host only accepts connections from the local device. */
export function isLoopbackHost(host: string): boolean {
  const normalized = normalizeBindHost(host)?.toLowerCase();
  if (!normalized) return false;
  if (normalized === "localhost") return true;
  if (normalized.startsWith("127.")) return true;
  if (normalized.includes(":")) {
    try {
      const canonical = new URL(`http://[${normalized}]/`).hostname;
      return canonical === "[::1]" || canonical === "[::ffff:7f00:1]";
    } catch {
      return false;
    }
  }
  return false;
}

export type WebAccessBindScope = "local" | "network" | "custom";

export function bindHostScope(host: string): WebAccessBindScope {
  if (host === "127.0.0.1") return "local";
  if (host === "0.0.0.0") return "network";
  return "custom";
}

export const defaultWebServerPreference = { enabled: false, host: "127.0.0.1", port: 3920 } as const;

export const webServerPreferenceSchema = z.strictObject({
  enabled: z.boolean().default(defaultWebServerPreference.enabled),
  host: z.string().transform((value, ctx) => {
    const normalized = normalizeBindHost(value);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "Enter an IP address or hostname to listen on." });
      return z.NEVER;
    }
    return normalized;
  }),
  port: z.number().int().min(1).max(65535),
});
export type WebServerPreference = z.infer<typeof webServerPreferenceSchema>;

export const webServerStatusSchema = z.enum(["stopped", "starting", "running", "error"]);
export type WebServerStatus = z.infer<typeof webServerStatusSchema>;

export const webServerEndpointScopeSchema = z.enum(["loopback", "network"]);
export type WebServerEndpointScope = z.infer<typeof webServerEndpointScopeSchema>;

export const webServerEndpointSchema = z.strictObject({
  url: z.string(),
  scope: webServerEndpointScopeSchema,
  interfaceName: z.string().optional(),
});
export type WebServerEndpoint = z.infer<typeof webServerEndpointSchema>;

export const webServerPasswordSchema = z.string()
  .min(webServerPasswordMinLength, `Password must be at least ${webServerPasswordMinLength} characters.`)
  .max(webServerPasswordMaxLength, `Password must be at most ${webServerPasswordMaxLength} characters.`)
  .refine(value => value.trim().length > 0, "Password cannot be blank.");

export const webServerSetPasswordInputSchema = z.strictObject({
  password: webServerPasswordSchema,
  revokeSessions: z.boolean().default(true),
});
export type WebServerSetPasswordInput = z.input<typeof webServerSetPasswordInputSchema>;

export const webServerSessionIdSchema = z.string().min(1).max(128);

export const webServerSessionSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  createdAt: z.string(),
  lastSeenAt: z.string(),
  activeConnections: z.number().int().min(0),
});
export type WebServerSession = z.infer<typeof webServerSessionSchema>;

export const webServerAuthStateSchema = z.strictObject({
  passwordSet: z.boolean(),
  passwordUpdatedAt: z.string().nullable(),
  sessions: z.array(webServerSessionSchema),
});
export type WebServerAuthState = z.infer<typeof webServerAuthStateSchema>;

export const defaultWebServerAuthState: WebServerAuthState = {
  passwordSet: false,
  passwordUpdatedAt: null,
  sessions: [],
};

export const webServerStateSchema = z.strictObject({
  preference: webServerPreferenceSchema,
  status: webServerStatusSchema,
  endpoints: z.array(webServerEndpointSchema),
  clientCount: z.number().int().min(0),
  error: z.string().nullable(),
  auth: webServerAuthStateSchema,
});
export type WebServerState = z.infer<typeof webServerStateSchema>;

export interface WebServerBridge {
  get(): Promise<WebServerState>;
  set(value: WebServerPreference): Promise<WebServerState>;
  disconnectClients(): Promise<WebServerState>;
  setPassword(input: WebServerSetPasswordInput): Promise<WebServerState>;
  clearPassword(): Promise<WebServerState>;
  revokeSession(sessionId: string): Promise<WebServerState>;
  revokeAllSessions(): Promise<WebServerState>;
  onChanged(listener: (state: WebServerState) => void): () => void;
}
