import { z } from "zod";
import type { ModelAuthorizationPrompt } from "../../shared/configuration.ts";

export const modelOAuthDataSchema = z.record(z.string(), z.json());
export type ModelOAuthData = z.infer<typeof modelOAuthDataSchema>;

export type ModelAuthorization = {
  /** The host supplies the callback deadline. Device verification expires upstream. */
  prompt: { kind: "callback"; url: string } | Extract<ModelAuthorizationPrompt, { kind: "device" }>;
  result: Promise<
    | { kind: "grant"; data: ModelOAuthData }
    | { kind: "retry"; start(signal: AbortSignal): Promise<ModelAuthorization> }
  >;
};

/** The adapter alone interprets the credential data owned by a connection. */
export interface ModelOAuthAdapter {
  start(root: string, previous: ModelOAuthData | undefined, signal: AbortSignal): Promise<ModelAuthorization>;
  read(data: ModelOAuthData): {
    accessToken: string;
    expiresAt: number;
    refresh?(signal: AbortSignal): Promise<{ data: ModelOAuthData; accessToken: string }>;
    invalidate(): ModelOAuthData;
  };
}

export class OAuthReauthorization extends Error {}
