import type { RecordQuery } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { nodeView } from "@asterism-app/runtime/session/view";
import type { SessionNode } from "@asterism-app/runtime/shared/session";

/** Fixed in-memory history for renderer read tests, recording which bodies were requested. */
export function historyFixture(nodes: SessionNode[]) {
  const snapshot = sessionSnapshot(nodeView("s", "", nodes, nodes.at(-1)?.id ?? null));
  const reads: string[] = [];
  const remote = { ...snapshot, records: { ...snapshot.records, async all(query: RecordQuery) {
    const records = snapshot.records.all(query);
    reads.push(...records.map(record => record.id));
    return records;
  } } } as unknown as RendererSessionSnapshot;
  return { remote, reads };
}
