import { builtin } from "@asterism-app/builtin-api/contracts";
import { defineChannel } from "@asterism-app/sdk/contracts";

export type PasswordRequest = { id: string; command: string };
export type PasswordReply = { id: string; password: string | null };
export const PasswordPrompt = defineChannel<PasswordReply, PasswordRequest | null>(builtin.name("agent.password-prompt"));
