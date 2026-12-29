import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const toolsMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  toolPreparing: {
    id: "tools.resources.call.preparing",
    defaultMessage: "Preparing resource operation…",
  },
  toolPreparingList: {
    id: "tools.resources.list.preparing",
    defaultMessage: "Preparing to list resources…",
  },
  toolPreparingInspect: {
    id: "tools.resources.inspect.preparing",
    defaultMessage: "Preparing to inspect a resource…",
  },
  toolPreparingScript: {
    id: "tools.resources.script.preparing",
    defaultMessage: "Preparing resource orchestration…",
  },
  toolResourceScript: {
    id: "tools.resources.script",
    defaultMessage: "Orchestrate resources",
  },
  toolScriptQueued: {
    id: "tools.script.queued",
    defaultMessage: "Queued",
  },
  toolScriptRunning: {
    id: "tools.script.running",
    defaultMessage: "Running",
  },
  toolScriptElapsed: {
    id: "tools.script.elapsed",
    defaultMessage: "{seconds}s",
  },
  toolScriptTimedOut: {
    id: "tools.script.timedOut",
    defaultMessage: "Timed out",
  },
  toolScriptCalls: {
    id: "tools.script.calls",
    defaultMessage: "{count, plural, one {# call} other {# calls}}",
  },
  toolScriptFailedCount: {
    id: "tools.script.failedCount",
    defaultMessage: "{count} failed",
  },
  toolScriptPartialCount: {
    id: "tools.script.partialCount",
    defaultMessage: "{count} partial",
  },
  toolScriptInput: { id: "tools.script.input", defaultMessage: "Input" },
  toolScriptCode: {
    id: "tools.script.code",
    defaultMessage: "Code",
  },
  toolScriptLogs: {
    id: "tools.script.logs",
    defaultMessage: "Logs",
  },
  toolScriptValue: {
    id: "tools.script.returnValue",
    defaultMessage: "Return value",
  },
  toolScriptFilePreview: {
    id: "tools.script.filePreview",
    defaultMessage: "Preview image",
  },
  toolScriptFileSaveAs: {
    id: "tools.script.fileSaveAs",
    defaultMessage: "Save as…",
  },
  toolScriptFileSaved: {
    id: "tools.script.fileSaved",
    defaultMessage: "Saved {name}",
  },
  toolScriptDownloadRequested: {
    id: "tools.script.downloadRequested",
    defaultMessage: "Download requested for {name}",
  },
  toolScriptFileSaveFailed: {
    id: "tools.script.fileSaveFailed",
    defaultMessage: "The file could not be saved.",
  },
  toolScriptFileUnavailable: {
    id: "tools.script.fileUnavailable",
    defaultMessage: "Preview unavailable",
  },
  toolScriptFileTooLarge: {
    id: "tools.script.fileTooLarge",
    defaultMessage: "This image is too large to preview.",
  },
  toolResourceList: {
    id: "tools.resources.list",
    defaultMessage: "List resources",
  },
  toolResourceInspect: {
    id: "tools.resources.inspect",
    defaultMessage: "Inspect resource",
  },
  toolResourceCall: {
    id: "tools.resources.call",
    defaultMessage: "Operate resource",
  },
  toolResourceCount: {
    id: "tools.resources.count",
    defaultMessage: "{count, plural, one {# resource} other {# resources}}",
  },
  toolResourceRestricted: {
    id: "tools.resources.restricted",
    defaultMessage: "Restricted",
  },
  toolNoResources: {
    id: "tools.resources.empty",
    defaultMessage: "No resources are currently linked.",
  },
  toolResourceState: {
    id: "tools.resources.state",
    defaultMessage: "Resource state",
  },
  toolResourceLinks: {
    id: "tools.resources.links",
    defaultMessage: "Links",
  },
  toolResourceLinksIncoming: {
    id: "tools.resources.linksIncoming",
    defaultMessage: "Incoming",
  },
  toolResourceLinksOutgoing: {
    id: "tools.resources.linksOutgoing",
    defaultMessage: "Outgoing",
  },
  toolResourceSelf: {
    id: "tools.resources.self",
    defaultMessage: "Self",
  },
  toolAvailableTools: {
    id: "tools.resources.availableTools",
    defaultMessage: "Available tools",
  },
  toolRequiresInteraction: {
    id: "tools.requiresInteraction",
    defaultMessage: "User interaction",
  },
  toolNoTools: {
    id: "tools.resources.noTools",
    defaultMessage: "No tools are available for this resource.",
  },
  toolCount: {
    id: "tools.resources.toolCount",
    defaultMessage: "{count, plural, one {# tool} other {# tools}}",
  },
  toolStateItems: {
    id: "tools.resources.stateItems",
    defaultMessage: "{count, plural, one {# item} other {# items}}",
  },
  toolStateTrue: {
    id: "tools.resources.stateTrue",
    defaultMessage: "Yes",
  },
  toolStateFalse: {
    id: "tools.resources.stateFalse",
    defaultMessage: "No",
  },
}));
