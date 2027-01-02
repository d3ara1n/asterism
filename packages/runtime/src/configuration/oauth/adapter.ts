import { z } from "zod";

export const modelOAuthDataSchema = z.record(z.string(), z.json());
export type ModelOAuthData = z.infer<typeof modelOAuthDataSchema>;

export type ModelAuthorization = {
  /** Browser destination to open; may be a prefilled verification_uri_complete for device flow. */
  url: string;
  /** Human-readable verification code, never the device credential used for polling. */
  userCode?: string;
  /** Display verification URL (verification_uri) when device authorization also has a code-embedded url. */
  verificationUrl?: string;
  /** Epoch milliseconds when this authorization attempt expires. */
  expiresAt?: number;
  result: Promise<
    | { kind: "grant"; data: ModelOAuthData }
    | { kind: "retry"; start(signal: AbortSignal): Promise<ModelAuthorization> }
  >;
};

/** The adapter alone interprets the credential data owned by a connection. */
export interface ModelOAuthAdapter {
  /** Device authorization polls upstream directly instead of binding a local callback, so it works from Web Access too. */
  flow?: "callback" | "device";
  start(root: string, previous: ModelOAuthData | undefined, signal: AbortSignal): Promise<ModelAuthorization>;
  read(data: ModelOAuthData): {
    accessToken: string;
    expiresAt: number;
    refresh?(signal: AbortSignal): Promise<{ data: ModelOAuthData; accessToken: string }>;
    invalidate(): ModelOAuthData;
  };
}

export class OAuthReauthorization extends Error {}
