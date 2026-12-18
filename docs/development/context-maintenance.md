# Context maintenance

Context maintenance keeps working context relevant, reliable, and small enough for the model to use. A context shake reviews tool exchanges for relevance. Compaction frees space by replacing an older prefix with a checkpoint. Both preserve the original conversation. The Agent controls timing and retention. The model protocol owns the encoding and validation of native checkpoints.

## Selecting a checkpoint

For each workbench Agent request, search this Agent's checkpoints on the current timeline from newest to oldest and use the first applicable one. A text summary is always applicable. A native checkpoint requires [Native mode](model-configuration.md#context-compaction) and the same protocol, even when it contains readable text. A newer summary therefore supersedes an older compatible native checkpoint. With no match, project the conversation from the beginning. Shake decisions and text summaries are local to the conversation and work across models, connections, and protocols.

The model service carries a native checkpoint separately from ordinary model messages. It replays the checkpoint before the retained groups. A summary enters the message projection as a context item. Both forms can be used by subsequent work, shake, and compaction requests. The configured method determines how the next checkpoint is generated, so native compaction can start from a text summary. Work request diagnostics record which checkpoint was used, with null denoting the full path.

## Budget and boundaries

Workbench Agents and pool-hosted subagents check their context budget before each work request. A continuing workbench Agent also checks after a final response. Automatic triggering reserves 15% of the model window, rounded up, with a minimum of 16,384 tokens. This leaves room for the temporary instruction and generation, but a large addition between checks can still exceed the window. The trigger and diagnostic displays share the reserve calculation. Manual compaction goes directly to the same retention policy and checkpoint operation, bypassing the threshold even when the window is unknown. Neither operation consumes a work-request count.

Budget estimation prefers the current model’s most recent eligible reported input usage, then estimates additions. The request must have used the selected checkpoint and started after the last effective shake. An unrelated checkpoint leaves the anchor valid. An empty review leaves the budget unchanged. Unknown windows do not trigger automatic maintenance.

Reported input already includes cached tokens. Character estimates are not persisted as reported usage and do not promise exact multimodal token counts.

The retention boundary targets 20,000 recent tokens and falls between complete units of the untransformed timeline projection. Response blocks and their tool outcomes stay together, including interleaving created by projection. A long turn can retain from a complete response inside it.

If the full maintenance input fits, apply the ordinary shake cycle. With no eligible prefix, ordinary compaction leaves recent messages intact. A known window that leaves no room after the reserve fails the automatic check before generation. Segmented compaction also requires positive capacity after fixed input.

## Oversized context

Switching models or methods can expose a long stretch of original history. Estimate the full input with the temporary instruction for the operation about to run. The shake estimate also includes the temporary tags for eligible tool results. Manual compaction skips shake, so its estimate includes only the summary instruction for Summary and no extra instruction for Native. If a full shake would reach the window limit, automatic maintenance goes directly to segmented compaction. Reviewing a fragment would judge tool redundancy without the rest of the active conversation.

Each segment fits as many whole groups as the estimated budget permits after reserving headroom and accounting for system instructions, tools, and the previous checkpoint. Native checkpoints use the reported output token count when available. Otherwise only readable text contributes to the estimate. The planner targets the same recent overlap within each segment. When that overlap would prevent progress, the planner shortens it just enough to reach the first legal boundary within the segment budget. If no complete prefix can advance the boundary while retaining an input or response, maintenance fails explicitly.

Apply each completed checkpoint immediately and project again. Keep compacting without shake until the estimate is below or at the ordinary maintenance threshold, even when a full review would fit sooner. Stopping or failing partway preserves completed segments. Character estimates, attachments, request transforms, and protocol overhead can cause the service to reject an estimated fit.

## Context shake

A shake aims to be lossless for the task. The model judges which exchanges are irrelevant, superseded, or redundant in the conversation it sees. When every exchange still matters, keeping them all is a successful review. The model can misjudge relevance, but selective removal generally preserves more detail than summarizing an entire prefix. It can also free enough space to defer compaction. These benefits explain why an eligible shake comes first, even when compaction will still be necessary.

If there are completed calls in the active projection and no shake since the selected checkpoint, review the calls. Otherwise plan compaction. A successful review, including an empty selection, triggers an immediate budget check. Continued pressure or a later threshold crossing goes directly to compaction. The cycle restarts when a checkpoint is applied, independently of the retention boundary.

Eligible tool results carry temporary `tool-record` tags. A workbench Agent uses the timeline record ID after request transforms. A pool-hosted subagent uses the response ID and block ordinal from its run. The final input asks for a JSON object mapping those IDs to brief removal reasons. There is no removal quota. The retained material must independently support continuation even if all the selected exchanges and their reasons were absent. A reason explains redundancy rather than preserving unique evidence.

The complete selection must parse and refer only to tagged results, with a nonempty reason for each. Invalid output fails the review without recording a partial selection. A workbench Agent stores reasons and measurements in a `ContextShake` record. A pool-hosted subagent records them in its audit and updates its in-memory groups. Each affected assistant call becomes an escaped `removed-tool-call` text annotation in its original position, and its result is omitted. Other calls remain paired. Neither the maintenance event nor the temporary task is a conversation message.

Moving before a shake excludes its effects. A later compaction reads the reviewed projection. The handoff instruction asks the model to omit maintenance annotations from the checkpoint. Replacements in the retained suffix remain effective even after the next cycle starts.

## Execution ownership

Both containers run maintenance inside the existing task and cancellation scope. The shared policy owns threshold checks, operation selection, generation, retries, result validation and the budget check after a shake. The container supplies the current projection and usage estimate, legal retention boundaries, activity feedback and result application. Workbench Agents project timeline records. [Pool-hosted subagents](subagent-pool.md) operate on linear in-memory groups.

The independent compaction entry requires a settled Agent, whether its last turn completed or remains incomplete. The controller checks that condition and registers its task synchronously, so the condition applies to backend callers as well as interface commands. An existing conversation or compaction task rejects another independent start. No eligible prefix is a normal no-op without a model request.

Manual compaction owns a managed task and shares the Agent's busy state and stop action. It does not consume drafts, emit a turn-ended event, or resume conversation execution afterward. Input accepted during it remains queued. Success, failure, and cancellation preserve the preceding conversation's turn state.

## Checkpoint generation

The Agent prepares the same model target, thinking level, system instructions, tool declarations, and messages as for ordinary continuation. A text summary request includes the previous checkpoint, if present, and the full selected segment including its retained tail. Recent corrections can therefore inform which earlier decisions matter even when those corrections will also be retained verbatim. Request transforms, attachment handling, and protocol rules for replaying reasoning and native continuation data apply as usual. Compaction adds no transcript conversion or tool-result truncation.

A temporary final input asks for a text checkpoint. Each attempt uses the model's configured output limit and has no tool executor. A tool call invalidates the attempt. The instruction and streamed response stay outside conversation history.

The summary preserves goals, constraints, decisions, progress, unresolved work, necessary identities, and relevant skill references. Consequential inputs retain their source kind and the Agent or resource address and name; event facts remain attributable to their source. Verified facts, suggestions, and unverified claims retain distinct status. Repeated compaction updates the previous summary with newly summarized material.

Native compaction sends the selected checkpoint, if any, and exactly the prefix being replaced. Responses uses an explicit `compaction_trigger` and returns an encrypted item. Messages uses on-demand summarization and returns a signed block whose text and signature must be replayed verbatim. The protocol decoder requires successful completion and one usable checkpoint. Other output items stay out of the conversation and any accompanying tool calls remain unexecuted. The host emits the checkpoint followed by the measured finish event. The retained messages follow the checkpoint on subsequent requests.

## Persistence and projection

A successful workbench compaction appends a `ContextCheckpoint` record with its retained boundary, model, prior estimate, and actual completion data.

The checkpoint's append position and its retention boundary are distinct. Later model projection selects the latest applicable checkpoint, validates its boundary against timeline metadata, and reads original bodies from that retained boundary. Request origins can precede the retained interval and remain validated against the complete metadata path. When a retained response starts before the boundary, its intervening positions are also read to verify that the cut preserves complete projected groups. An unreadable checkpoint encountered during selection fails explicitly.

Moving before the checkpoint excludes it. A damaged or invalid boundary fails explicitly instead of silently trimming history.

Compaction activity and failures are transient view feedback. The conversation view maintains a reading window independently of the model selection.

## Failure and cancellation

Each shake, summary, or native compaction has the same retry allowance as a work request, up to three additional attempts. Each segment has its own allowance. An attempt repeats only the current generation against the selected history and boundary. Previously committed segments remain in place. Provider failures marked retryable use cancellable backoff and provider delay headers. Invalid text or shake selections can be sampled again immediately. Length limits, content filtering, local failures and cancellation end the attempt without retry.

If a shake cannot produce a valid selection, its failure remains visible and the Agent considers compaction with all exchanges intact. The run skips further reviews until a checkpoint is applied. Starting a new run allows a fresh review. A valid empty selection, in contrast, records a successful review on the timeline.

Unresolved provider errors, failed compactions and local preparation or persistence errors stop execution. Cancellation leaves the current attempt uncommitted. Asterism suggests switching to Summary when native checkpoint validation fails or Messages explicitly rejects a checkpoint signature or its content. Other provider errors retain their original diagnosis and retry eligibility. The Agent leaves the choice of method to the user and never silently discards the checkpoint or resubmits the request in another mode.
