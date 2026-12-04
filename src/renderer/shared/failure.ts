import type { RendererFailure } from "../../shared/renderer-failure";

import { describeRendererFailure } from "../../shared/renderer-failure-details";
import { captureInterfaceFailure } from "./crash-reports";

/** Explicit fatal reports preserve JavaScript and React stacks across the desktop bridge. */
export function reportRendererFailure(stage: RendererFailure["stage"], error: unknown, componentStack?: string | null): void {
  captureInterfaceFailure(stage, error);
  window.host.reportFailure(describeRendererFailure(stage, error, componentStack));
}
