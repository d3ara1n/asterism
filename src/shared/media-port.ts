import type { MediaRequest, planMediaResponse } from "@asterism-app/runtime/shared/media.ts";

export interface MediaOpen extends Pick<MediaRequest, "method" | "range"> {
  kind: "media.open";
  connectionId: string;
  id: string;
}

/** A fresh port carries one response. Each pull permits one chunk or EOF; a premature close is an error. */
export type MediaReply =
  | { kind: "head"; plan: ReturnType<typeof planMediaResponse> }
  | { kind: "chunk"; bytes: Uint8Array }
  | { kind: "end" };
