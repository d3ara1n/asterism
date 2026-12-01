import type { Json } from "./json.ts";
import type { McpCatalogServer, McpServerState, McpCallResult, McpProgress } from "./mcp.ts";

export type { McpContent, McpCallResult, McpProgress } from "./mcp.ts";
/** Bound to the server instance and tool identity captured by resolve. */
export interface McpToolHandle {
  readonly serverId: string;
  readonly serverName: string;
  readonly toolName: string;
  call(args: Record<string, Json>, options: { signal: AbortSignal; progress(value: McpProgress): void }): Promise<McpCallResult>;
}
export interface McpServices {
  states(): McpServerState[];
  catalog(): McpCatalogServer[];
  connect(serverId: string, signal: AbortSignal): Promise<void>;
  resolve(toolId: string): McpToolHandle;
  subscribe(listener: () => void): () => void;
}
