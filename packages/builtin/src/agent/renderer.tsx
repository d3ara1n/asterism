import { AgentView, ReadAgentAttachment } from "./data.ts";
import { IslandPanel, creationEntry, cardRenderer, useRendererResource, type RendererModule } from "@asterism-app/sdk/renderer";
import { Bot, File } from "lucide-react";
import type { z } from "zod";

import { contextRecallToolRenderer } from "./context-recall/view";
import { agentStateToolRenderer } from "./self-state/view";
import { updateStepsToolRenderer } from "./steps/view";
import { commonMessages } from "../messages/common";
import { Agent, builtin, CreateAgent, inputFileName } from "@asterism-app/builtin-api/contracts";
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
import { createJumpOpener } from "../shared/resource-jump";
import { ResourceLocationActions } from "@asterism-app/sdk/ui";
import { AttachmentPreview } from "../shared/attachment-preview";
import { FilePreview } from "../shared/attachments";
import { previewKind } from "../shared/preview-kind";
import { parseAgentTurnLocation, parseAttachmentLocation } from "./reference";
import { agentIsland } from "./dynamic-island/AgentIsland";

import { agentCard as appearance } from "../shared/card-appearance.ts";

const openTurn = createJumpOpener(parseAgentTurnLocation);

export default {
  resources: [{
    kind: Agent.kind,
    label: commonMessages.kindAgent,
    icon: <Bot size={16} />,
    card: appearance,
    dynamicIsland: agentIsland,
    async locationFiles(location, { resource, calls, signal }) {
      const position = parseAttachmentLocation(location);
      if (!position) return {};
      const part = await calls.invoke(ReadAgentAttachment, position, { object: resource, signal });
      return part ? { file: { content: part.file, filename: inputFileName(part) } } : {};
    },
    async open(location, context) {
      const position = parseAttachmentLocation(location);
      if (!position) return openTurn(location, context);
      const { resource, calls, content, island, origin, focus } = context;
      const part = await calls.invoke(ReadAgentAttachment, position, { object: resource });
      if (!part) return false;
      const name = inputFileName(part), kind = previewKind(part);
      return island.open({
        key: `attachment:${resource.sessionId}:${resource.id}:${location}`, label: name,
        description: location, icon: <File size={16} />, size: "content", origin,
        render: () => kind ? <AttachmentPreview part={part} content={content} kind={kind} island
          actions={<ResourceLocationActions resource={resource} location={location} />} />
          : <IslandPanel title={name}><FilePreview part={part} content={content} /></IslandPanel>,
      }, { focus });
    },
  }],
  cards: [cardRenderer(AgentView, {
    ...appearance,
    Body: AgentBody,
    Header: ConversationHeader,
    panels: agentPanels,
  })],
  tools: [peekToolRenderer, sendToolRenderer, waitToolRenderer, agentStateToolRenderer, contextRecallToolRenderer, updateStepsToolRenderer],
  records: agentRecordViews,
  creations: [creationEntry(CreateAgent, { id: "asterism.builtin/agent.configured", label: commonMessages.kindAgent, icon: <Bot size={16} />, group: "agents", InputView: AgentInput, triggers: { menu: {} } })],
  async prepare({ signal }) {
    agentUI.register({ id: builtin.name("agent.configuration"), Component: ConfigurationToolbarItem }, { signal });
    agentUI.register({ id: builtin.name("agent.context"), Component: ContextToolbarItem }, { signal });
  },
} satisfies RendererModule;

function AgentBody({ data }: { data: z.infer<typeof AgentView.schema> }) {
  const object = useRendererResource();
  const interaction = useAgentConversation(object, data.selection !== null, data.executionState, data.drafts, data.prediction);
  return <SkillReferences><AgentConversationProvider value={interaction}>
    <AgentUI selection={data.selection}><Conversation feedback={data.feedback}
      manualThrough={data.manualThrough} activity={data.activity} executionStartedAt={data.executionStartedAt} /></AgentUI>
  </AgentConversationProvider></SkillReferences>;
}
