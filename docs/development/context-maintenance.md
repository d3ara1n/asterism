# Context maintenance

The built-in Agent relieves context pressure in two stages. A context shake removes redundant tool exchanges from model input. Compaction generates a checkpoint from the full active conversation and replaces an older prefix in subsequent requests. Both leave recorded history unchanged.

## Budget and boundaries

Workbench Agents and pool-hosted subagents check their context budget before each work request. A continuing workbench Agent also checks after a final response. Automatic triggering reserves 15% of the model window, rounded up, with a minimum of 16,384 tokens. This leaves room for the temporary instruction and generation, but a large addition between checks can still exceed the window. The trigger and diagnostic displays share the reserve calculation. Manual compaction goes directly to the same retention policy and checkpoint operation, bypassing the threshold even when the window is unknown. Neither operation consumes a work-request count.

Budget estimation prefers the current model’s most recent eligible reported input usage, then estimates additions. Requests originating before a checkpoint or a nonempty shake cannot anchor the new projection. An empty review leaves the budget unchanged. Unknown windows do not trigger automatic maintenance.

Reported input already includes cached tokens. Character estimates are not persisted as reported usage and do not promise exact multimodal token counts.

The retention boundary targets 20,000 recent tokens and falls between complete units of the untransformed timeline projection. Response blocks and their tool outcomes stay together, including interleaving created by projection. A long turn can retain from a complete response inside it.

No legal summarizable prefix means no forced deletion of recent text.

## Context shake

The latest successful maintenance operation on the Agent's current path or in the delegated run determines the next automatic operation. If there are completed calls in the active projection and no shake since the last checkpoint, review the calls. Otherwise plan compaction. A successful review, including an empty selection, triggers an immediate budget check. Continued pressure or a later threshold crossing goes directly to compaction. The cycle restarts when a checkpoint is applied, independently of the retention boundary.

The review uses the same one-shot continuation as compaction. Eligible tool results carry temporary `tool-record` tags. A workbench Agent uses the timeline record ID after request transforms; a pool-hosted subagent uses the response ID and block ordinal from its run. The final input asks for a JSON object mapping those IDs to brief removal reasons. There is no removal quota. The retained material must independently support continuation even if all the selected exchanges and their reasons were absent. A reason explains redundancy rather than preserving unique evidence.

The complete selection must parse and refer only to tagged results, with a nonempty reason for each. Invalid output fails the review without recording a partial selection. A workbench Agent stores reasons and measurements in a `ContextShake` record. A pool-hosted subagent records them in its audit and updates its in-memory groups. Each affected assistant call becomes an escaped `removed-tool-call` text annotation in its original position, and its result is omitted. Other calls remain paired. Neither the maintenance event nor the temporary task is a conversation message.

Moving before a shake excludes its effects. A later compaction reads the reviewed projection. The handoff instruction asks the model to omit maintenance annotations from the checkpoint. Replacements in the retained suffix remain effective even after the next cycle starts.

## Execution ownership

Context maintenance neither starts an Agent loop nor controls turn boundaries. Both containers invoke `relieveContextPressure` inside the existing task and cancellation scope. It owns threshold checks, operation selection, one-shot generation, result validation and the budget check after a shake. The container supplies the current projection and usage estimate, legal retention boundaries, activity feedback and result application. Workbench Agents project timeline records; [pool-hosted subagents](subagent-pool.md) operate on linear in-memory groups.

The independent compaction entry requires a settled Agent, whether its last turn completed or remains incomplete. The controller checks that condition and registers its task synchronously, so the condition applies to backend callers as well as interface commands. An existing conversation or compaction task rejects another independent start. No eligible prefix is a normal no-op without a model request.

Manual compaction owns a managed task and shares the Agent's busy state and stop action. It does not consume drafts, emit a turn-ended event, or resume conversation execution afterward. Input accepted during it remains queued. Success, failure, and cancellation preserve the preceding conversation's turn state.

## Summary request

The Agent prepares the same model target, thinking level, system instructions, tool declarations, and messages as for ordinary continuation. The request includes the previous checkpoint, if present, and all active messages through the latest exchange. Recent corrections can therefore inform which earlier decisions matter even when those corrections will also be retained verbatim. Request transforms, attachment handling, and protocol rules for replaying reasoning and native continuation data apply as usual. Compaction adds no transcript conversion or tool-result truncation.

A temporary final input asks for a text checkpoint. A single generation stream uses the model's configured output limit and has no tool executor. A tool call fails the summary. The instruction and streamed response are not conversation messages.

The summary preserves goals, constraints, decisions, progress, unresolved work, necessary identities, and relevant skill references. Consequential inputs retain their source kind and the Agent or resource address and name; event facts remain attributable to their source. Verified facts, suggestions, and unverified claims retain distinct status. Repeated compaction updates the previous summary with newly summarized material.

## Persistence and projection

A successful summary appends an ordinary Agent summary record with its retained boundary, model, prior estimate, and actual completion data.

The summary's append position and its retention boundary are distinct. Later model projection selects the latest matching summary by contract and emitting Agent, validates its boundary against timeline metadata, and reads original bodies from that retained boundary. Request origins can precede the retained interval and remain validated against the complete metadata path. When a retained response starts before the boundary, its intervening positions are also read to verify that the cut preserves complete projected groups. An unreadable latest summary fails explicitly instead of falling back to an earlier one.

Moving before the summary excludes it. A damaged or invalid boundary fails explicitly instead of silently trimming history.

Compaction activity and failures are transient view feedback. The saved summary establishes history; a view can keep its current reading window independently.

## Failure and cancellation

Empty output, incomplete streams, truncation, unexpected tools, and model errors retain the original projection and mark the corresponding transient activity as failed with the error details. Cancellation does not commit a partial result.

A persistence failure stops execution; it is not treated as a harmless summary-generation failure.
