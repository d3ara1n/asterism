import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const settingsMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  languageLoadFailed: { id: "settings.language.loadFailed", defaultMessage: "The language preference could not be loaded." },
  settings: {
    id: "settings.title",
    defaultMessage: "Settings",
  },
  allSettings: {
    id: "settings.all",
    defaultMessage: "All settings",
  },
  generalTitle: {
    id: "settings.general.title",
    defaultMessage: "General",
  },
  interfaceTitle: { id: "settings.interface.title", defaultMessage: "Interface" },
  showUsage: { id: "settings.sidebar.showUsage", defaultMessage: "Show usage" },
  notificationsLabel: { id: "settings.notifications.label", defaultMessage: "Desktop notifications" },
  notificationsSummary: { id: "settings.notifications.summary", defaultMessage: "Send system notifications when the window is not visible." },
  notificationsUnsupported: { id: "settings.notifications.unsupported", defaultMessage: "System notifications are unavailable in this environment." },
  notificationsAll: { id: "settings.notifications.all", defaultMessage: "All" },
  notificationsAttention: { id: "settings.notifications.attention", defaultMessage: "Needs attention & errors" },
  notificationsOff: { id: "settings.notifications.off", defaultMessage: "Off" },
  notificationsLoadFailed: { id: "settings.notifications.loadFailed", defaultMessage: "The notification preference could not be loaded." },
  notificationsSaveFailed: { id: "settings.notifications.saveFailed", defaultMessage: "The notification preference could not be saved." },
  usageTitle: { id: "settings.usage.title", defaultMessage: "Usage statistics" },
  usageBudget: { id: "settings.usage.budget", defaultMessage: "Monthly budget" },
  usageBudgetHint: { id: "settings.usage.budgetHint", defaultMessage: "Estimated spending target in USD; usage statistics show this month's pace against it." },
  usageBudgetNone: { id: "settings.usage.budgetNone", defaultMessage: "None" },
  usageBudgetReset: { id: "settings.usage.budgetReset", defaultMessage: "Remove monthly budget" },
  generalSummary: {
    id: "settings.general.summary",
    defaultMessage: "App preferences and management",
  },
  languageLabel: {
    id: "settings.language.label",
    defaultMessage: "Interface language",
  },
  aboutTitle: {
    id: "settings.about.title",
    defaultMessage: "About",
  },
  aboutSummary: {
    id: "settings.about.summary",
    defaultMessage: "A personal AI workbench",
  },
  aboutStickerPeelLabel: {
    id: "settings.about.sticker.peel",
    defaultMessage: "Peel off the Asterism icon sticker",
  },
  aboutInspectionTitle: {
    id: "settings.about.inspection.title",
    defaultMessage: "Factory QC · Passed",
  },
  aboutInspectionNoGradients: {
    id: "settings.about.inspection.noGradients",
    defaultMessage: "Purple AI gradients",
  },
  aboutInspectionNoSparkles: {
    id: "settings.about.inspection.noSparkles",
    defaultMessage: "Gratuitous sparkle buttons",
  },
  aboutInspectionNoBuzzwords: {
    id: "settings.about.inspection.noBuzzwords",
    defaultMessage: "“Reimagine everything” copy",
  },
  aboutInspectionWorkbench: {
    id: "settings.about.inspection.workbench",
    defaultMessage: "Hand-tuned desktop workbench",
  },
  aboutInspectionFootnote: {
    id: "settings.about.inspection.footnote",
    defaultMessage: "…okay, except for this sticker and plate.",
  },
  aboutInspectionRestick: {
    id: "settings.about.inspection.restick",
    defaultMessage: "Stick back on",
  },
  aboutIdentity: {
    id: "settings.about.identity.label",
    defaultMessage: "Application ID",
  },
  aboutLogs: {
    id: "settings.about.logs.label",
    defaultMessage: "Logs",
  },
  aboutOpenLogs: {
    id: "settings.about.logs.open",
    defaultMessage: "Open folder",
  },
  aboutRecoveryPoints: {
    id: "settings.about.recoveryPoints.label",
    defaultMessage: "Recovery points",
  },
  aboutRecoveryPointsHint: {
    id: "settings.about.recoveryPoints.hint",
    defaultMessage: "Saved automatically before data upgrades.",
  },
  aboutOpenRecoveryPoints: {
    id: "settings.about.recoveryPoints.open",
    defaultMessage: "Open folder",
  },
  feedbackTitle: { id: "settings.about.feedback.title", defaultMessage: "Feedback" },
  feedbackOpen: { id: "settings.about.feedback.open", defaultMessage: "Write feedback" },
  feedbackPrompt: { id: "settings.about.feedback.prompt", defaultMessage: "Describe a bug or share a suggestion" },
  feedbackEmail: { id: "settings.about.feedback.email", defaultMessage: "Contact email (optional)" },
  feedbackPrivacy: { id: "settings.about.feedback.privacy", defaultMessage: "Send your feedback to Sentry. Include an email address if you’d like us to contact you about this feedback. No screenshots, logs, or conversations are attached." },
  feedbackSend: { id: "settings.about.feedback.send", defaultMessage: "Send" },
  feedbackSending: { id: "settings.about.feedback.sending", defaultMessage: "Sending…" },
  feedbackSent: { id: "settings.about.feedback.sent", defaultMessage: "Feedback sent. Thank you!" },
  feedbackFailed: { id: "settings.about.feedback.failed", defaultMessage: "Could not send your feedback. Please try again." },
  crashReports: {
    id: "settings.about.crashReports.label",
    defaultMessage: "Send error reports",
  },
  crashReportsHint: {
    id: "settings.about.crashReports.hint",
    defaultMessage: "Send the app version, generic error types, filtered app stacks, and known crash reasons to Sentry. This helps us identify recurring errors and which versions are affected. Basic reports do not include conversations, workspace content, credentials, or memory dumps. Sentry can see the connection’s IP address.",
  },
  crashReportsMinidumps: {
    id: "settings.about.crashReports.minidumps",
    defaultMessage: "Include native crash dumps",
  },
  crashReportsMinidumpsHint: {
    id: "settings.about.crashReports.minidumpsHint",
    defaultMessage: "Send crash-time memory snapshots to Sentry to help diagnose crashes that app stacks cannot explain. Dumps can contain sensitive data in memory, including conversation or workspace contents and API keys. Requires error reporting to be on.",
  },
  crashReportsMinidumpsStop: {
    id: "settings.about.crashReports.minidumpsStop",
    defaultMessage: "Uploads stopped. Restart to stop collecting dumps locally.",
  },
  crashReportsRestart: {
    id: "settings.about.crashReports.restart",
    defaultMessage: "Starts after restart.",
  },
  crashReportsSaveFailed: {
    id: "settings.about.crashReports.saveFailed",
    defaultMessage: "Could not save the error reporting preference",
  },
  aboutDeveloper: {
    id: "settings.about.developer.title",
    defaultMessage: "Developer",
  },
  aboutDeveloperGitHub: {
    id: "settings.about.developer.github",
    defaultMessage: "Open GitHub profile",
  },
  aboutDeveloperWebsite: {
    id: "settings.about.developer.website",
    defaultMessage: "Open website",
  },
  aboutSource: {
    id: "settings.about.source.label",
    defaultMessage: "Source code",
  },
  aboutSourceOpen: {
    id: "settings.about.source.open",
    defaultMessage: "Open repository",
  },
  aboutCopyIdentity: {
    id: "settings.about.identity.copy",
    defaultMessage: "Copy application ID",
  },
  aboutIdentityCopied: {
    id: "settings.about.identity.copied",
    defaultMessage: "Application ID copied",
  },
  aboutIdentityCopyFailed: {
    id: "settings.about.identity.copyFailed",
    defaultMessage: "Application ID could not be copied",
  },
  appearance: {
    id: "settings.appearance.title",
    defaultMessage: "Appearance",
  },
  appearanceSummary: {
    id: "settings.appearance.summary",
    defaultMessage: "Colors, density, and canvas",
  },
  providers: {
    id: "settings.providers.title",
    defaultMessage: "Providers",
  },
  providersSummary: {
    id: "settings.providers.summary",
    defaultMessage: "Model and web service connections",
  },
  languageSystem: {
    id: "settings.language.system",
    defaultMessage: "System",
  },
  languageSummary: {
    id: "settings.language.summary",
    defaultMessage: "Choose the interface language. Changes apply immediately.",
  },
  languageSaveFailed: {
    id: "settings.language.saveFailed",
    defaultMessage: "The language preference could not be saved.",
  },
  conversationsTitle: {
    id: "conversations.title",
    defaultMessage: "Conversations",
  },
  conversationCount: {
    id: "conversations.count",
    defaultMessage: "{count, plural, one {# conversation} other {# conversations}}",
  },
  archivedCount: {
    id: "conversations.archivedCount",
    defaultMessage: "{count, plural, =0 {Recycle bin is empty} one {# archived conversation} other {# archived conversations}}",
  },
  recycleBin: {
    id: "conversations.recycleBin",
    defaultMessage: "Recycle bin",
  },
  retentionDays: { id: "conversations.retentionDays", defaultMessage: "Delete archived conversations after" },
  archiveDays: { id: "conversations.archiveDays", defaultMessage: "Archive sleeping sessions after" },
  sleepDays: { id: "conversations.sleepDays", defaultMessage: "Sleep when idle for" },
  lifecycleDays: { id: "conversations.lifecycleDays", defaultMessage: "{days, plural, one {# day} other {# days}}" },
  lifecycleNever: { id: "conversations.lifecycleNever", defaultMessage: "Never" },
  recycleBinEmpty: {
    id: "conversations.recycleBin.empty",
    defaultMessage: "No archived conversations.",
  },
  archivedAt: {
    id: "conversations.archivedAt",
    defaultMessage: "Archived {date}",
  },
  restoreConversation: {
    id: "conversations.restore",
    defaultMessage: "Restore",
  },
  restoreConversationLabel: {
    id: "conversations.restore.label",
    defaultMessage: "Restore {title}",
  },
}));
