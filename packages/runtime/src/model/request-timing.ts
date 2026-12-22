import type { RequestTiming } from "@asterism-app/sdk/contracts";

/** From model invocation start to received terminal state; excludes subsequent caller tool execution. */
export class RequestTimer {
  transport: RequestTiming["transport"] = "http";
  private readonly startedAt = new Date().toISOString();
  private readonly started = performance.now();
  private firstOutputMs: number | null = null;
  private firstTextMs: number | null = null;
  private firstReasoningMs: number | null = null;
  private lastOutputMs: number | null = null;
  private outputChunks = 0;
  private result: RequestTiming | undefined;

  output(kind: "text" | "thinking" | "toolcall", delta: string): void {
    if (!delta.length || this.result) return;
    const elapsed = performance.now() - this.started;
    this.firstOutputMs ??= elapsed;
    if (kind === "text") this.firstTextMs ??= elapsed;
    if (kind === "thinking") this.firstReasoningMs ??= elapsed;
    this.lastOutputMs = elapsed;
    this.outputChunks++;
  }

  end(outcome: RequestTiming["outcome"]): RequestTiming {
    return this.result ??= {
      transport: this.transport, startedAt: this.startedAt, endedAt: new Date().toISOString(),
      durationMs: performance.now() - this.started,
      firstOutputMs: this.firstOutputMs, firstTextMs: this.firstTextMs,
      firstReasoningMs: this.firstReasoningMs, lastOutputMs: this.lastOutputMs,
      outputChunks: this.outputChunks, outcome,
    };
  }
}
