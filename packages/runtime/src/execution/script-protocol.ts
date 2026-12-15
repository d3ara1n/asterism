import type { Json, ToolCompletion, ToolCallInput } from "@asterism-app/sdk/contracts";

export interface ScriptInput {
  code: string;
  tools: string[];
  interrupt: SharedArrayBuffer;
}
/** A bound handle sends its address separately from the tool payload. */
export interface ScriptResourceAddress { resourceId: string; tool: string }
/** Read-only file metadata sent into the worker; authoritative ContentRefs stay on the host. */
export interface ScriptFileMeta {
  token: number;
  mediaType: string;
  filename?: string;
  size?: number;
}
export type ScriptRequest =
  | { type: "call"; id: number; name: string; input: ToolCallInput; address?: ScriptResourceAddress }
  | { type: "log"; value: Json }
  | { type: "done"; value: Json; files: number[] }
  | { type: "error"; message: string };
/** Private bridge payload; script code receives only result, with projections retained by object identity. */
export interface ScriptReply {
  id: number;
  result: ToolCompletion;
  text: string;
  files: ScriptFileMeta[];
}
