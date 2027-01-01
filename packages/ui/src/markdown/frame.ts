import type { ComarkParseFn } from "comark";

export interface MarkdownInput {
  source: string;
  streaming: boolean;
  parse: ComarkParseFn;
  pending: boolean;
}

/** The caller already holds the latest source. While a live parse is running, keep
 * its input stable instead of putting intermediate revisions on Comark's serial queue.
 * A final document or a different parser always starts its own observation. */
export function markdownInput(current: MarkdownInput, source: string, streaming: boolean, parse: ComarkParseFn): MarkdownInput {
  if (current.parse === parse && current.streaming === streaming
    && (current.source === source || (streaming && current.pending))) return current;
  return { source, streaming, parse, pending: true };
}
