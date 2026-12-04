import type { RendererFailure } from "./renderer-failure.ts";

export function describeRendererFailure(stage: RendererFailure["stage"], error: unknown, componentStack?: string | null): RendererFailure {
  return { stage, message: String(error), ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
    ...(componentStack ? { componentStack } : {}) };
}

/** Local diagnostics only: preserve the supplied stacks without interpreting their frames. */
export function formatRendererFailure({ stage, message, stack, componentStack }: RendererFailure): string {
  const hasHeading = stack === message || stack?.startsWith(`${message}\n`) || stack?.startsWith(`${message}\r\n`);
  return [`Renderer / ${stage}`, !hasHeading && message, stack, componentStack && `Component stack:\n${componentStack}`]
    .filter(Boolean).join("\n");
}
