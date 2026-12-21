import type { ContentRef } from "./content.ts";
import type { ContentReader } from "./content-runtime.ts";
import type { FileRef } from "./files.ts";

/** An immutable file from a host reader, or a provider address resolved on explicit open. */
export type PreviewSource = { content: ContentReader; ref: ContentRef } | { file: FileRef };

/** The host binds input drafts to contracts; business input carries only ContentRef. The host closes drafts after command success and preserves them for retry after failure. */
export interface RendererContentInput extends ContentReader {
  stage(source: Blob | Uint8Array, options?: { signal?: AbortSignal; progress?(bytes: number, total: number): void }): Promise<ContentRef>;
  /** Hold existing content from a host reader without uploading it again. Returns byte sizes in reference order. */
  retain(refs: readonly ContentRef[], source: ContentReader): Promise<readonly number[]>;
  /** Release this draft's hold on the reference. Captured submissions and persistent references are unaffected. */
  release(ref: ContentRef): Promise<void>;
  close(): Promise<void>;
}
export interface RendererInputOptions { content?: RendererContentInput }
