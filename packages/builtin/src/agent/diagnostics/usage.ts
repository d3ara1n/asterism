import type { DiagnosticRequest } from "./history.ts";

/** Hit-rate numerator and denominator use the same conversation work requests with complete reports, excluding maintenance requests.
 * Cache writes share that basis and are known only when every counted request reports them. */
export function cacheUsage(requests: readonly DiagnosticRequest[]) {
  const reported = requests.flatMap(request => {
    const usage = request.kind === "response" ? request.completion?.usage : null;
    return usage?.input != null && usage.cacheRead != null ? [{ input: usage.input, read: usage.cacheRead, write: usage.cacheWrite }] : [];
  });
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  const writes = reported.flatMap(usage => usage.write == null ? [] : [usage.write]);
  return reported.length ? {
    read: sum(reported.map(usage => usage.read)),
    input: sum(reported.map(usage => usage.input)),
    write: writes.length === reported.length ? sum(writes) : null,
    count: reported.length,
  } : null;
}
