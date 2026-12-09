import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const modelCompatibilityMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  thinkingLevels: { id: "compatibility.customThinkingLevels.title", defaultMessage: "Custom thinking levels" },
  thinkingLevelsDescription: {
    id: "compatibility.customThinkingLevels.description",
    defaultMessage: "Map standard levels to upstream effort values. Does not change available levels, history or token budgets.",
  },
  thinkingLevel: {
    id: "compatibility.customThinkingLevels.effort.description",
    defaultMessage: "An upstream effort string, or null to omit effort. Unset uses the protocol default.",
  },
  thinkingBudgets: { id: "compatibility.customThinkingBudgets.title", defaultMessage: "Custom thinking budgets" },
  thinkingBudgetsDescription: {
    id: "compatibility.customThinkingBudgets.description",
    defaultMessage: "Use manual thinking instead of adaptive thinking for Messages requests. Empty settings use built-in budgets; specified levels override them in tokens.",
  },
  thinkingBudget: {
    id: "compatibility.customThinkingBudgets.budget.description",
    defaultMessage: "Thinking tokens for this level. Unset uses the built-in budget based on the total output cap.",
  },
  promptCaching: { id: "compatibility.messagesPromptCaching.title", defaultMessage: "Prompt caching" },
  promptCachingDescription: {
    id: "compatibility.messagesPromptCaching.description",
    defaultMessage: "Request prompt caching on Messages endpoints that support automatic caching.",
  },
  customUserAgent: { id: "compatibility.customUserAgent.title", defaultMessage: "Custom User-Agent" },
  customUserAgentDescription: {
    id: "compatibility.customUserAgent.description",
    defaultMessage: "Override the User-Agent header for model requests and connection tests.",
  },
  userAgent: {
    id: "compatibility.customUserAgent.header.description",
    defaultMessage: "HTTP client identity. Overrides the identity supplied by the caller.",
  },
  affinityHeader: { id: "compatibility.affinityHeader.title", defaultMessage: "Affinity header" },
  affinityHeaderDescription: {
    id: "compatibility.affinityHeader.description",
    defaultMessage: "Send a stable conversation ID in a custom HTTP header for routing and cache affinity. Standalone calls and connection tests use a temporary ID.",
  },
  affinityHeaderName: { id: "compatibility.affinityHeader.header.title", defaultMessage: "Header name" },
  affinityHeaderNameDescription: {
    id: "compatibility.affinityHeader.header.description",
    defaultMessage: "HTTP header name (for example, x-opencode-session, x-grok-conv-id, or x-session-affinity).",
  },
  systemMessageInMessages: { id: "compatibility.systemMessageInMessages.title", defaultMessage: "System prompt in messages" },
  systemMessageInMessagesDescription: {
    id: "compatibility.systemMessageInMessages.description",
    defaultMessage: "Send the system prompt in the first input message instead of the instructions field.",
  },
  promptRole: { id: "compatibility.systemMessageInMessages.role.title", defaultMessage: "Message role" },
  promptRoleDescription: { id: "compatibility.systemMessageInMessages.role.description", defaultMessage: "Use developer for reusable instructions, or system if the endpoint requires it." },
  responsesReasoning: { id: "compatibility.responsesReasoning.title", defaultMessage: "Responses reasoning fields" },
  responsesReasoningDescription: {
    id: "compatibility.responsesReasoning.description",
    defaultMessage: "Adapt endpoint field shapes and accepted request parameters. Plain text, summaries and opaque continuation remain native capabilities.",
  },
  reasoningContent: { id: "compatibility.responsesReasoning.content.title", defaultMessage: "Reasoning content shape" },
  reasoningContentDescription: { id: "compatibility.responsesReasoning.content.description", defaultMessage: "Defaults to an array of reasoning_text parts." },
  encryptedReasoning: { id: "compatibility.responsesReasoning.encryptedContent.title", defaultMessage: "Request encrypted content" },
  encryptedReasoningDescription: {
    id: "compatibility.responsesReasoning.encryptedContent.description",
    defaultMessage: "Defaults to true. Disable when the endpoint does not accept reasoning.encrypted_content in include.",
  },
  reasoningSummary: { id: "compatibility.responsesReasoning.summary.title", defaultMessage: "Request a reasoning summary" },
  reasoningSummaryDescription: {
    id: "compatibility.responsesReasoning.summary.description",
    defaultMessage: "Defaults to true. Disable when the endpoint does not accept reasoning.summary.",
  },
  reasoningInputSummary: { id: "compatibility.responsesReasoning.requireInputSummary.title", defaultMessage: "Always include a history summary field" },
  reasoningInputSummaryDescription: {
    id: "compatibility.responsesReasoning.requireInputSummary.description",
    defaultMessage: "Send an empty summary for reasoning history items that have no summary.",
  },
  responsesOmitStoredItems: { id: "compatibility.responsesOmitStoredItems.title", defaultMessage: "Omit stored Responses item references" },
  responsesOmitStoredItemsDescription: {
    id: "compatibility.responsesOmitStoredItems.description",
    defaultMessage: "Strip stored item IDs and references from stateless history. Tool call IDs are preserved.",
  },
  responsesOmitPromptCacheKey: { id: "compatibility.responsesOmitPromptCacheKey.title", defaultMessage: "Omit prompt cache key" },
  responsesOmitPromptCacheKeyDescription: {
    id: "compatibility.responsesOmitPromptCacheKey.description",
    defaultMessage: "Do not send prompt_cache_key on Responses requests and connection tests.",
  },
  responsesWrapFreeformTools: { id: "compatibility.responsesWrapFreeformTools.title", defaultMessage: "Wrap freeform tools as functions" },
  responsesWrapFreeformToolsDescription: {
    id: "compatibility.responsesWrapFreeformTools.description",
    defaultMessage: "Send freeform tool calls as functions with a single text argument instead of native custom tools.",
  },
  toolFilesAsUserMessage: { id: "compatibility.toolFilesAsUserMessage.title", defaultMessage: "Tool files in a user message" },
  toolFilesAsUserMessageDescription: {
    id: "compatibility.toolFilesAsUserMessage.description",
    defaultMessage: "Send files from tool results in a following user message, with a reference in the tool result.",
  },
}));
