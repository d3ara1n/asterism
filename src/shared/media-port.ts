import type { MediaRequest } from "@asterism-app/runtime/shared/media.ts";

export interface MediaOpen extends Pick<MediaRequest, "method" | "range" | "download"> {
  kind: "media.open";
  connectionId: string;
  id: string;
}

/** A fresh port carries one response. Each pull permits one chunk or EOF; a premature close is an error. */
export type MediaReply =
  | { kind: "head"; status: number; headers: Record<string, string>; body: boolean }
  | { kind: "chunk"; bytes: Uint8Array }
  | { kind: "end" };
