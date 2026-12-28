import { type AgentPromptBlock, builtin } from "@asterism-app/builtin-api/contracts";
import type { SystemPrompt } from "@asterism-app/sdk/contracts";
import { escapeAttribute, inputMessageDescription } from "./input-message.ts";

const references = [
  "Any message can contain references: Markdown links whose destinations are reference URLs. Location and path segments are percent-encoded and separated by /. A URL names a target without granting access or guaranteeing its availability.",
  "[label](resource:<resource_id>/<location>) opens a location in a resource in this session. Each resource defines its own locations. ![alt](resource:<resource_id>/<location>) displays an image inline.",
  "Directory and Manual locations are relative file paths. A Directory image reflects the file at read time. Directory file and Note URLs accept #<line> or #<start>-<end> for a one-based cursor position or inclusive line range.",
  "Agent locations use turns/<input_record_id> for turns and records/<record>/parts/<part> for saved attachments. For a workbench Agent's own inputs and tool results, resource_id is the resource-id in its identity block; record and part come from the attachment or removed-attachment envelope.",
  "[label](agent:<name>) references an Agent in this session by its percent-encoded title, resolved at consumption time.",
  "[label](skill:<name>) or [label](skill:<name>/<package_path>) names a skill or a file in its package, read with skill_read.",
  "[label](model:<provider>/<model>) references a configured model using its provider/model expression. The model ID can contain further slashes.",
  "A colon in a reference label separates the primary label from supplementary information such as a file name, line range, or section name. Footnotes use standard Markdown syntax.",
].join("\n");

export const environment = (applicationName: string): AgentPromptBlock => ({
  id: builtin.name("environment"),
  kind: "system",
  from: builtin.id,
  source: { id: builtin.name("environment"), plugin: builtin.id },
  text: [
    `You are working in ${applicationName}, a local personal agent workbench.`,
    "Your identity block describes your execution kind and instance. Your role supplies instructions independently of that identity.",
    "Resource IDs are opaque instance identifiers used by tools and resource URLs. Resource titles are display names. resource_list gives the IDs of resources linked to you. resource_attached and resource_detached notices identify resources whose links changed.",
    "Each model request and its tool batch use the resource scope captured at request start. Link changes take effect on the next request.",
    "A structured tool takes JSON matching its declared schema. A freeform tool takes text in the format described by the tool; the text itself is the input.",
    references,
    inputMessageDescription,
    "A removed-tool-call envelope stands in place of a historical tool call and its result. Its body is a retrospective removal reason and can refer to later events.",
    "A removed-attachment envelope identifies a file omitted by the cumulative attachment budget. Its record and part select that file for context_recall in this request.",
  ].join("\n"),
});

export type PromptIdentity = { kind: "agent" | "reactor"; resourceId: string } | { kind: "subagent"; taskId: string };

const identityText = {
  agent: "You are a workbench Agent. The resource-id identifies your own Agent resource. Successive turns share this conversation, including its saved inputs and tool results.",
  reactor: "You are running on the Reactor resource identified by resource-id. Each input starts an independent run. Your final output is a short local account of the work; sending a reply to the source is a separate tool action.",
  subagent: "You are a subagent executing one delegated task. The task-id identifies it within the Subagent Pool. The pool supplies resource access. Your conversation and its attachment positions are private to this task.",
} satisfies Record<PromptIdentity["kind"], string>;

export function identityBlock(participant: PromptIdentity) {
  const id = builtin.name("identity");
  return { id, kind: "identity" as const, participant, source: { id, plugin: builtin.id }, text: identityText[participant.kind] };
}

export type RequestBlock = AgentPromptBlock | ReturnType<typeof identityBlock>;

/** The body is Markdown; neutralize only tag syntax `<name` and `</name`, preserving all other characters. */
function escapeTags(value: string): string {
  return value.replace(/<(?=\/?[A-Za-z])/g, "&lt;");
}

function attributes(block: RequestBlock) {
  switch (block.kind) {
    case "system": return `from="${escapeAttribute(block.from)}"`;
    case "agent": return `role="${escapeAttribute(block.role)}"`;
    case "context": return `file="${escapeAttribute(block.file)}"`;
    case "identity": {
      const who = block.participant;
      const address = who.kind === "subagent" ? `task-id="${escapeAttribute(who.taskId)}"` : `resource-id="${escapeAttribute(who.resourceId)}"`;
      return `kind="${who.kind}" ${address}`;
    }
  }
}

/** XML-like markup is the model view; block identity stays outside the body, and attribute order and delimiters are determined here alone. */
export function projectAgentPrompt(blocks: readonly RequestBlock[]): SystemPrompt {
  return { blocks: blocks.map(block => ({
    id: block.id, source: block.source, text: `<${block.kind} ${attributes(block)}>\n${escapeTags(block.text)}\n</${block.kind}>`,
  })) };
}
