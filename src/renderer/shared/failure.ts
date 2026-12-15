import type { RendererFailure } from "@asterism-app/runtime/shared/renderer-failure";

import { describeRendererFailure } from "@asterism-app/runtime/shared/renderer-failure-details";
import { captureInterfaceFailure } from "./crash-reports";
import { host } from "../host";

/** Explicit fatal reports preserve JavaScript and React stacks across the desktop bridge. */
export function reportRendererFailure(stage: RendererFailure["stage"], error: unknown, componentStack?: string | null): void {
  captureInterfaceFailure(stage, error);
  host.reportFailure(describeRendererFailure(stage, error, componentStack));
}
