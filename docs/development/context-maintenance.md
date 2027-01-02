# Context maintenance

Context maintenance keeps working context relevant, reliable, and small enough for the model to use. Context pruning reviews tool exchanges for relevance. Compaction frees space by replacing an older prefix with a checkpoint. Both preserve the original exchanges on the execution timeline. Builtin controls timing and retention. The model protocol owns the encoding and validation of native checkpoints.

## Agent timelines

One resource can supply access to several [execution timelines](agent-model.md#history-execution-timeline-and-model-context). A workbench Agent reads ungrouped records and addressed context from the selected session path. The adapter preserves session positions needed to order responses without loading grouped bodies. A Reactor run selects its own source and group **before** indexing positions, selecting checkpoints and loading messages. Filtering just the visible messages would let a concurrent run affect request origins or supply a native continuation. A [contained Agent](subagent-pool.md) appends facts to a private linear timeline in memory.

The shared projection groups responses, pairs tools within each response, applies pruning decisions and selects the retained suffix. A provider call ID reused in another response does not establish submission or completion here. Work, pruning and compaction use the same context transforms. Each transform receives the execution `timelineId` within its session. A transform may omit an exchange without changing the underlying timeline or the retention boundary.

The Agent reads a snapshot and writes through a timeline adapter. A response recorder pairs each tool submission with the completion sink returned by that adapter. The session adapter fills a pending operation at its original position. The memory adapter replaces the pending entry at the same sequence and updates the activity view. Neither completion changes a previously captured request. Checkpoints and pruning decisions append at the tip in both stores.

## Attachment budget

Agents, Reactor runs and pool-hosted subagents share the same file projection for work and pruning. After context transforms, model modality and the individual 8 MiB limit determine eligibility. The request keeps the newest contiguous suffix of eligible parts whose combined size fits 8 MiB. Both limits count stored bytes before transport encoding. Count each occurrence even when the store deduplicates identical bytes. This is independent of the token budget and does not bound the entire wire request.

Attachment positions pair the one-based record sequence with the one-based index among **all** saved input parts or tool outcome model parts. Sender envelopes, file address descriptions, context transforms and review markers do not renumber the source. A native file with provenance has an adjacent metadata envelope. When the file is not sent, its description retains the same position. Synthetic parts without provenance have no recorded address.

An attachment envelope carries the position, not the owner. The [execution identity](agent-model.md#choosing-the-right-identity) supplies the workbench Agent resource ID for a saved attachment URL. A Reactor run or delegated task can use positions for recall without implying an Agent resource location. For a budget omission eligible for recall, the request emits a `removed-attachment` marker with a capacity reason and indexes only that request's marked positions. A lookup through `context_recall` returns the recorded file as a new tool result under the same budget. No omission decision is persisted, and neither the historical content roots nor the Agent's pruning state change.

## Selecting a checkpoint

For each request, search the checkpoints on its execution timeline from newest to oldest and use the first applicable one. A text summary is always applicable. A native checkpoint requires [Native mode](model-configuration.md#context-compaction) and the same protocol, even when it contains readable text. A newer summary therefore supersedes an older compatible native checkpoint. With no match, project the execution timeline from the beginning. Pruning decisions and text summaries are local to that timeline and work across models, connections, and protocols.

The model service carries a native checkpoint separately from ordinary model messages. It replays the checkpoint before the retained groups. A summary enters the message projection as a context item. Both forms can be used by subsequent work, pruning, and compaction requests. The configured method determines how the next checkpoint is generated, so native compaction can start from a text summary. Work request diagnostics record which checkpoint was used, with null denoting the full path.

## Budget and boundaries

Agents, Reactor runs and pool-hosted subagents check their context budget before each work request. A continuing workbench Agent also checks after a final response. The reserve is the larger of 16,384 tokens and 15% of the window rounded up, capped at one quarter of the window rounded down. For a 32,768-token window the Agent checks for pressure above 24,576 tokens. This leaves room for the temporary instruction and generation, but a large addition between checks can still exceed the window. The trigger and diagnostic displays share the reserve calculation. Manual compaction bypasses both review and the pressure threshold, including when the window is unknown. Maintenance does not consume a work-request count.

Budget estimation prefers the most recent eligible work request’s reported input, including cached tokens. The recorded provider and model ID must match, the checkpoint selection must be known and equal to the current one, and the request must start with that checkpoint already in effect. An unknown selection is not a full-path measurement. An unrelated checkpoint leaves the anchor valid. Unknown windows do not trigger automatic maintenance.

For calls in the measured input that a later review removes, the budget subtracts estimated argument and result text and adds the escaped removal notes. Savings exclude attachments and framing and cannot consume the fixed system, tool declaration and checkpoint budget. Groups added after the request started are estimated in their current form, so pruning a new call counts only its replacement. A fresh work measurement already reflects earlier reviews. The adjusted budget is an estimate, not a new window measurement for diagnostics.

Without an eligible measurement the Agent estimates the full active projection. Both budget checks and segment selection count message text, readable reasoning or its summary, tool names, arguments and result text. File references, protocol identifiers and opaque continuation payloads do not measure model input by their serialized length. Character estimates do not promise exact multimodal token counts.

The Agent deducts the reserve, the prepared system prompt including resource instructions and skills, the effective tool declarations and the selected checkpoint from the window. A model without tool support incurs no tool declaration cost. Automatic compaction targets half the remaining capacity, capped at 20,000 recent tokens. Manual compaction targets zero recent tokens: even a single group is eligible. Cuts fall between complete units of the untransformed timeline projection, so the actual overlap can exceed the target. Response blocks and their tool outcomes stay together, including interleaving created by projection. A long turn can retain from a complete response inside it.

When a full review fits, automatic maintenance applies the pruning cycle. Without an eligible prefix, automatic compaction leaves recent messages intact. When maintenance is needed but fixed input and reserve leave no capacity for history, the Agent reports the limitation. Window size alone does not disqualify a model.

## Oversized context

Switching models or methods can expose a long stretch of original history. Estimate the full input with the temporary instruction for the operation about to run. The pruning estimate also includes the temporary tags for eligible tool results. Manual compaction skips pruning, so its estimate includes only the summary instruction for Summary and no extra instruction for Native. If a full pruning request would reach the window limit, automatic maintenance goes directly to segmented compaction. Reviewing a fragment would judge tool redundancy without the rest of the active conversation.

Each segment fits as many whole groups as the estimated budget permits after reserving headroom and accounting for system instructions, tools, and the previous checkpoint. Native checkpoints use the reported output token count when available. Otherwise the estimate counts readable summary text and any readable history retained inside the checkpoint. The protocol measures retained characters when decoding the window so the Agent can budget and report them without interpreting the payload or displaying the history as a summary.

Automatic compaction targets the same recent overlap within each segment. When that overlap would prevent progress, the planner shortens it just enough to reach the first legal boundary within the segment budget. Automatic segments retain an input or response. A manual segment can consume every group that fits. If no complete prefix can advance the boundary within the segment budget, the operation fails explicitly.

Apply each completed checkpoint immediately and project again. Automatic segments stop once the estimate is at or below the maintenance threshold. Manual segments continue to the timeline position captured at command admission. Each reads the latest applicable checkpoint and only the remaining groups through that position. Later arrivals are outside the command. Stopping or failing partway preserves completed segments. Character estimates, attachments, request transforms, and protocol overhead can cause the service to reject an estimated fit.

## Context pruning

Pruning protects the quality of working context near the window limit. At that point the model can judge earlier tool exchanges in light of later decisions and results. It removes only material that is irrelevant, superseded, or redundant for continuing the task. Keeping every exchange is a successful review when all of them still matter. Freeing enough space to defer compaction is a secondary benefit. Even when compaction follows immediately, it reads the reviewed context.

If there are completed calls in the active projection and no pruning since the selected checkpoint, review the calls. Otherwise plan compaction. A successful review, including an empty selection, triggers an immediate budget check. Continued pressure or a later threshold crossing goes directly to compaction. The cycle restarts when a checkpoint is applied, independently of the retention boundary.

Eligible tool results carry temporary `tool-record` tags. Each reference is `T` followed by the original one-based sequence: the session record's append position for an Agent or Reactor run, or the entry's append position on the contained Agent's timeline. Removing or reordering items leaves references unchanged. The numbers can have gaps. Each review attempt accepts only references actually tagged in its projection. An Agent or Reactor run resolves them to timeline record IDs after request transforms. A pool-hosted subagent resolves them to response IDs and block ordinals. Pruning decisions use those underlying identities in history and the run audit.

The final input asks for a JSON object mapping the selected labels to brief removal reasons. These labels belong only to the review. There is no removal quota. The retained material must independently support continuation even if all the selected exchanges and their reasons were absent. A reason explains redundancy rather than preserving unique evidence.

The complete selection must parse and refer only to tagged results, with a nonempty reason for each. Invalid output fails the review without recording a partial selection. Both stores append the reasons and measurements as a pruning fact. The workbench uses a `ContextPruning` record; a pool-hosted run also reports the decision in its diagnostic audit. Each affected assistant call becomes an escaped `removed-tool-call` annotation in its original position with the tool name, outcome status and removal reason. Its result is omitted. Unlike an attachment omitted for capacity, a pruned exchange has no recall reference. Other calls remain paired. Neither the maintenance event nor the temporary task is a conversation message.

Moving before a pruning event excludes its effects. A later compaction reads the reviewed projection. The handoff instruction asks the model to omit maintenance annotations from the checkpoint. Replacements in the retained suffix remain effective even after the next cycle starts.

## Execution ownership

Each container runs maintenance inside the existing task and cancellation scope. The shared policy owns threshold checks, operation selection, generation, retries, result validation and the budget check after pruning. All use the same usage estimate and checkpoint planner. Each supplies its history, activity feedback and append operation. The host binds the environment before asynchronous prompt preparation. Each check uses the prepared prompt for generation when no further maintenance is needed. After pruning or a committed segment the next request captures a fresh environment. A measured finish contributes to usage even when subsequent stream validation prevents committing the checkpoint.

The independent compaction entry requires a settled Agent, whether its last turn completed or remains incomplete. The controller checks that condition and registers its task synchronously, so the condition applies to backend callers as well as interface commands. An existing conversation or compaction task rejects another independent start. With no new groups after the selected checkpoint, the command makes no model request.

Manual compaction owns a managed task and shares the Agent's busy state and stop action. It does not consume drafts, emit a turn-ended event, or resume conversation execution afterward. Input accepted during it remains queued. Success, failure, and cancellation preserve the preceding conversation's turn state.

## Checkpoint generation

The Agent prepares the same model target, thinking level, system instructions, tool declarations, and messages as for ordinary continuation. A text summary request includes the previous checkpoint, if present, and the full selected segment including its retained tail. Recent corrections can therefore inform which earlier decisions matter even when those corrections will also be retained verbatim. Request transforms and protocol rules for replaying reasoning and native continuation data apply as usual. Work and pruning use the normal attachment projection. Both compaction methods replace input and tool-result files with metadata envelopes after transforms, without opening files, preparing copies, or checking model modalities. This policy is independent of provider error details and request size. Compaction adds no transcript conversion or tool-result truncation.

A temporary final input asks for a text checkpoint. Each attempt uses the model's configured output limit and has no tool executor. A tool call invalidates the attempt. The instruction and streamed response stay outside conversation history.

The summary preserves goals, constraints, decisions, progress, unresolved work, necessary identities, and relevant skill references. Consequential inputs retain their source kind and the Agent or resource address and name; event facts remain attributable to their source. Verified facts, suggestions, and unverified claims retain distinct status. Repeated compaction updates the previous summary with newly summarized material.

Native compaction sends the selected checkpoint, if any, and exactly the prefix being replaced. The protocol decoder requires successful completion and one usable checkpoint. The host emits the checkpoint followed by the measured finish event. The retained messages follow the checkpoint on subsequent requests.

Responses uses the [Open Responses standalone compaction operation](https://www.openresponses.org/reference/2026-04-24). Its JSON result supplies a replacement input window, not a generation. The entire ordered `output` array forms one checkpoint, including any retained messages, calls, results and provider-specific fields. Replaying or compacting again copies this window verbatim before the local suffix. Calls inside it are history, never work to execute. A WebSocket turn starts a new chain from the compacted window without `previous_response_id`; subsequent turns can reuse the new prefix.

Messages uses on-demand summarization and returns a signed block whose text and signature must be replayed verbatim. Other output items stay out of the conversation and any accompanying tool calls remain unexecuted.

## Persistence and projection

A successful workbench compaction appends a `ContextCheckpoint` record with the inclusive end of the replaced prefix (`compactedThrough`), model, prior estimate, and actual completion data.

The checkpoint's append position and its retention boundary are distinct. Later model projection selects the latest applicable checkpoint, validates its boundary against timeline metadata, and reads original bodies starting at the successor on that path. The checkpoint itself follows the replaced prefix, so the successor always exists even if there are no remaining messages. Request origins can precede the retained interval and remain validated against the complete metadata path. When a retained response starts before the boundary, its intervening positions are also read to verify that the cut preserves complete projected groups. An unreadable checkpoint encountered during selection fails explicitly.

Moving before the checkpoint excludes it. A damaged or invalid boundary fails explicitly instead of silently trimming history.

Compaction activity and failures are transient view feedback. The shared content view maintains a reading window independently of the model selection. An Agent conversation can open at a checkpoint. A Reactor run remains readable from its input even after compaction.

## Failure and cancellation

Each summary or native compaction request has the same retry allowance as a work request, up to three additional attempts. Each segment has its own allowance. An attempt repeats only the current generation against the selected history and boundary. Previously committed segments remain in place. Provider failures marked retryable use cancellable backoff and provider delay headers. Retryable invalid compaction output can be sampled again immediately. Length limits, content filtering, local failures and cancellation end the attempt without retry.

Pruning is a single optimization attempt. A provider or network failure attributed to the model, or an invalid selection, leaves the failure visible and immediately advances to compaction with all exchanges intact. Error text and status codes do not control this transition. The run skips further reviews until a checkpoint is applied. Starting a new run allows a fresh review. A valid empty selection, in contrast, records a successful review on the timeline.

Failed compactions and local software, preparation or persistence errors stop execution. Cancellation leaves the current attempt uncommitted. Asterism suggests switching to Summary when native checkpoint validation fails or Messages explicitly rejects a checkpoint signature or its content. Other provider errors retain their original diagnosis and retry eligibility. The Agent leaves the choice of method to the user and never silently discards the checkpoint or resubmits the request in another mode.
