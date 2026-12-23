import type { z } from "zod";
import type { AgentInputPart } from "@asterism-app/builtin-api/contracts";
import type { ContentReader, RendererContentInput, RendererReceipt } from "@asterism-app/sdk/renderer";
import { ExchangeAgentDraft, type AgentDraft } from "../drafts-contract.ts";
import { copyDraft, createMessageDraft, type CopiedDraft, type MessageDraft } from "./draft.ts";
import { SubmissionIdentity } from "./submission.ts";

type ExchangeInput = z.infer<typeof ExchangeAgentDraft.schema>;
type InvokeExchange = (input: ExchangeInput, content?: RendererContentInput) => Promise<RendererReceipt>;
interface Exchange { input: ExchangeInput; incoming: CopiedDraft; replacement?: RendererContentInput }
type InputPhase = "idle" | "working" | "unconfirmed" | "retrying";

/** Retained input lifetime: one owner for operation admission, editor locking, exchange recovery, and their notifications. */
export class ConversationInput {
  readonly draft: MessageDraft;
  readonly submission = new SubmissionIdentity();
  private phase: InputPhase = "idle";
  private pending: Exchange | null = null;
  private closed = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly createContent: () => RendererContentInput) {
    this.draft = createMessageDraft(createContent);
  }

  readonly getSnapshot = () => this.phase;
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  private change(phase: InputPhase): void {
    this.phase = phase;
    this.draft.lock(phase !== "idle");
    for (const listener of this.listeners) listener();
  }

  private async operate<T>(phase: "working" | "retrying", work: () => Promise<T>): Promise<T> {
    this.change(phase);
    try { return await work(); }
    finally { this.change(this.pending ? "unconfirmed" : "idle"); }
  }

  async mutate(work: () => Promise<boolean>): Promise<boolean> {
    if (this.closed || this.phase !== "idle" || this.draft.getSnapshot().uploading) return false;
    return this.operate("working", work);
  }

  accepted(text = "", answeredReplyId?: string): void {
    this.submission.accepted();
    this.draft.accepted(text, answeredReplyId);
  }

  /** Retain history attachments while readable. Saving consumes the editor input even if navigation is then rejected. */
  async reedit(parts: readonly AgentInputPart[], source: ContentReader, rewind: () => Promise<boolean>, saveCurrent: () => Promise<boolean>): Promise<boolean> {
    return this.mutate(async () => {
      const incoming = await copyDraft(parts, source, this.createContent());
      let restored = false;
      try {
        if (this.closed || !await saveCurrent() || this.closed) return false;
        this.accepted();
        if (!await rewind() || this.closed) return false;
        this.draft.restore(incoming);
        restored = true;
        return true;
      } finally {
        if (!restored) await incoming.content.close();
      }
    });
  }

  private async copyCurrent(createContent: () => RendererContentInput): Promise<CopiedDraft | null> {
    const { text, files } = this.draft.getSnapshot();
    if (!text.trim() && !files.length) return null;
    return copyDraft(this.draft.parts(false), this.draft.content(), createContent());
  }

  /** The editor remains the source for a retry; the save command only borrows a separate hold. */
  async saveCurrent(createContent: () => RendererContentInput, save: (copy: CopiedDraft) => Promise<boolean>): Promise<boolean> {
    const copy = await this.copyCurrent(createContent);
    if (!copy) return true;
    try { return !this.closed && await save(copy); }
    finally { await copy.content.close(); }
  }

  /** Establish both holds before submitting. Only a submitted exchange needs confirmation on failure. */
  async exchange(item: Pick<AgentDraft, "id" | "parts">, source: ContentReader,
    createReplacement: () => RendererContentInput, invoke: InvokeExchange): Promise<RendererReceipt> {
    if (this.pending) throw new Error("A draft exchange is awaiting confirmation.");
    const incoming = await copyDraft(item.parts, source, this.createContent());
    let replacement: CopiedDraft | null = null;
    try {
      if (!this.closed) replacement = await this.copyCurrent(createReplacement);
      if (this.closed) throw new Error("The message editor is closed.");
      const input = { id: item.id, replacement: replacement?.parts ?? null };
      this.pending = {
        input: { ...input, submissionId: this.submission.forInput({ contract: ExchangeAgentDraft.id, input }) },
        incoming, replacement: replacement?.content,
      };
    } catch (error) {
      await Promise.all([incoming.content.close(), replacement?.content.close()]);
      throw error;
    }
    return this.confirmExchange(invoke);
  }

  async retryExchange(invoke: InvokeExchange): Promise<RendererReceipt | null> {
    if (this.closed || this.phase !== "unconfirmed") return null;
    return this.operate("retrying", () => this.confirmExchange(invoke));
  }

  private async releasePending(): Promise<void> {
    const exchange = this.pending;
    this.pending = null;
    if (exchange) await Promise.all([exchange.incoming.content.close(), exchange.replacement?.close()]);
  }

  private async confirmExchange(invoke: InvokeExchange): Promise<RendererReceipt> {
    const exchange = this.pending!;
    const result = await invoke(exchange.input, exchange.replacement);
    if (this.closed) return result;
    if (result.ok) {
      this.pending = null;
      this.submission.accepted();
      this.draft.restore(exchange.incoming);
      await exchange.replacement?.close();
    } else if (["invalid_request", "not_found"].includes(result.error.code)) {
      // Business rejection occurs in the resource action queue; an earlier submission that took effect first matches idempotent acceptance.
      await this.releasePending();
    }
    // Other receipts and transport exceptions retain the original operation and both holds for explicit retry.
    return result;
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([this.draft.close(), this.releasePending()]);
  }
}
