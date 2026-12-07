import { host, hostCapabilities } from "../host";

let sentryModule: Promise<typeof import("@sentry/electron/renderer")> | null = null;
function loadSentry() {
  sentryModule ??= import("@sentry/electron/renderer");
  return sentryModule;
}

export function startCrashReports(): void {
  if (!hostCapabilities.crashReports || !host.crashReports.active) return;
  void loadSentry().then(Sentry => {
    Sentry.init({
      maxBreadcrumbs: 0,
      integrations: defaults => defaults.filter(integration => integration.name === "GlobalHandlers" || integration.name === "Dedupe"),
    });
  }).catch(() => {});
}

export function captureInterfaceFailure(stage: "startup" | "render", error: unknown): void {
  if (!hostCapabilities.crashReports || !host.crashReports.active) return;
  void loadSentry().then(Sentry => {
    Sentry.captureException(error, { tags: { stage, "event.process": "renderer" } });
  }).catch(() => {});
}
