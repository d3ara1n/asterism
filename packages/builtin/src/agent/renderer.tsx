import { AgentView } from "./data.ts";
import { creationEntry, cardRenderer, useRendererObject, type RendererModule } from "@asterism-app/sdk/renderer";
import { Bot } from "lucide-react";
import type { z } from "zod";

import { agentStateToolRenderer } from "./self-state/view";
import { updateStepsToolRenderer } from "./steps/view";
import { commonMessages } from "../messages/common";
import { Agent, builtin, CreateAgent } from "@asterism-app/builtin-api/contracts";
import { agentUI } from "@asterism-app/builtin-api/renderer";
import { Conversation, ConversationHeader } from "./conversation/Conversation";
import { AgentInput } from "./creation";
import { agentRecordViews } from "./history";
import { agentPanels } from "./panels";
import { AgentUI } from "./ui/AgentUI";
import { AgentConversationProvider, useAgentConversation } from "./conversation/interaction";
import { ConfigurationToolbarItem, ContextToolbarItem } from "./conversation/Toolbar";
import { peekToolRenderer } from "./peek/view";
import { sendToolRenderer } from "./send/view";
import { waitToolRenderer } from "./wait/view";
import { SkillReferences } from "../skills/references";
import { clearResourceJump, requestResourceJump } from "../shared/resource-jump";
import { parseAgentTurnLocation } from "./reference";

import { agentCard as appearance } from "../shared/card-appearance.ts";

export default {
  resources: [{
    kind: Agent.kind,
    label: commonMessages.kindAgent,
    icon: <Bot className="size-4" />,
    card: appearance,
    async open(location, { resource, locate, focus }) {
      const turnId = parseAgentTurnLocation(location);
      if (!turnId) return false;
      const token = requestResourceJump(resource, turnId);
      const ok = await locate({ focus });
      if (!ok) clearResourceJump(resource, token);
      return ok;
    },
  }],
  cards: [cardRenderer(AgentView, {
    ...appearance,
    Body: AgentBody,
    Header: ConversationHeader,
    panels: agentPanels,
  })],
  tools: [peekToolRenderer, sendToolRenderer, waitToolRenderer, agentStateToolRenderer, updateStepsToolRenderer],
  records: agentRecordViews,
  creations: [creationEntry(CreateAgent, { id: "asterism.builtin/agent.configured", label: commonMessages.kindAgent, icon: <Bot className="size-4" />, group: "agents", InputView: AgentInput, triggers: { menu: {} } })],
  async prepare({ signal }) {
    agentUI.register({ id: builtin.name("agent.configuration"), Component: ConfigurationToolbarItem }, { signal });
    agentUI.register({ id: builtin.name("agent.context"), Component: ContextToolbarItem }, { signal });
  },
} satisfies RendererModule;

function AgentBody({ data }: { data: z.infer<typeof AgentView.schema> }) {
  const object = useRendererObject();
  const interaction = useAgentConversation(object, data.selection !== null, data.executionState, data.drafts);
  return <SkillReferences><AgentConversationProvider value={interaction}>
    <AgentUI selection={data.selection}><Conversation feedback={data.feedback} compressions={data.compressions}
      activity={data.activity} executionStartedAt={data.executionStartedAt} /></AgentUI>
  </AgentConversationProvider></SkillReferences>;
}
