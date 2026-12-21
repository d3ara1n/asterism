import type { SessionSnapshot } from "@asterism-app/sdk/contracts";
import { projectAgentContext, contextMessages } from "./projection.ts";

export function projectForAgent(snapshot: Pick<SessionSnapshot, "records">, agentId: string) {
  return contextMessages(projectAgentContext(snapshot, agentId));
}
