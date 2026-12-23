# Engineering glossary

These terms distinguish the concepts used when developing Asterism. Each definition states its meaning without prescribing an implementation shape.

## Objects and views

| Term | Meaning |
| --- | --- |
| Workspace | Persistent ownership of application configuration, folders, sessions, and templates |
| Folder | Optional named, colored grouping of sessions and templates |
| Session | A piece of ongoing work with a history tree, an execution cursor, and a workbench of resources and links |
| Canvas | Spatial view of a session's resources and their links |
| Active session | A non-sleeping, non-archived session eligible to attach runtime resources |
| Sleeping session | A paused session retained in the sidebar whose runtime lifetimes are ended until opened again |
| Agent configuration | Reusable instructions, model defaults, and execution budgets |
| Agent | Workbench resource with a continuing conversation projected from session history |
| Subagent Pool | Resource accepting delegations and supplying shared resource access to its tasks |
| Subagent | Contained participant executing one delegated task, not a workbench resource |
| Reactor | Execution resource that runs one independent noninteractive turn per accepted Agent message or resource event |
| Resource | Stable object identity, type, state, and lifecycle |
| Resource presence | Membership in a session’s current reconstructed resource set |
| Resource link | Directed relation from an available resource to a receiver |
| Link receiver | Resource whose type accepts links |
| Card | A view of a resource |
| View state | Presentation choices outside historical records |
| Retained object state | User-created frontend state retained while an object remains present |
| Item view state | Per-conversation-item choices retained across history eviction and remounts |
| Object island | Ordinary island presenting an object outside its canvas card; one per object |
| Auxiliary panel | Supplemental view inside an object surface |
| Space | Top-level switcher that translates whole pages (main page and settings) as units |
| Weave | Central coordinator for a root and its ordinary islands |
| Docked panel | Page-level side panel reserving width beside the central Weave |
| Workbench template | Static resource data, links, and arrangement used to create a new session |
| Archive | End session resource lifetimes and move the session out of normal lookup |
| Recovery point | Saved application data used for storage recovery, separate from resource history |

## History and execution

A session can contain multiple [execution timelines](agent-model.md#history-execution-timeline-and-model-context). When comparing other agent software, “session” may mean a single conversation rather than the Asterism workbench and its history.

| Term | Meaning |
| --- | --- |
| Session tree | Immutable records and their parent relationships |
| Session timeline | Ancestor path from the logical beginning to one endpoint of a session history tree |
| Execution timeline | Ordered working records for one conversation, Reactor run or subagent task, backed by session history or memory |
| Execution cursor | Persisted endpoint that receives new appends |
| History selection | UI candidate that has not changed the execution cursor |
| Branch | Presentation of an alternative continuation |
| Fork | Append a new continuation at a position that already has descendants |
| Snapshot | Fixed observation boundary, not an implicit restoration capability |
| Current data | Latest session/object values, independent of history reconstruction |
| Record source | Host-stamped emitting plugin and optional resource |
| Record group | Optional writer-supplied tag for related records, such as one Reactor run |
| Conversation | Continuing sequence of turns for one workbench Agent on the selected session path |
| Reactor run | Independent work on one accepted input, with at most one turn and its own record group |
| Subagent task | Pool-managed assignment with a private execution timeline and at most one turn |
| Input message | Text, stored-file, and file-reference parts submitted to an Agent or Reactor, with source attribution and independent delivery timing |
| Message sender | User, communicating Agent, or emitting resource, distinct from the receiving record writer |
| Resource event message | Plugin-formatted facts submitted as an Agent message with the emitting resource's identity and name |
| Turn | Work on one input or batch, including any delivered steering and subsequent requests for that work |
| Request | One model response and its tool batch |
| Block | Output organization and persistence unit |
| Model projection | Request-specific representation of historical facts |
| Model context | System instructions, projected timeline content and tool declarations available to the model for one request |
| Request environment | Configuration, credentials, context, and access captured for one request |
| Context maintenance | Keeping working context relevant and within the model window through context pruning and compaction while preserving recorded history |
| Context pruning | Selectively replacing redundant or irrelevant tool exchanges with removal reasons in working context |
| Context compaction | Replacing a prefix of model input with a checkpoint while retaining original history |
| Context checkpoint | A saved summary or protocol-native prefix and the boundary where retained execution records resume |
| Resource busy | Active work that depends on the current timeline |
| Settled | Relevant work has actually finished, including required cleanup |
| Last write wins | Later backend-processed writes replace earlier current values |
| Continuation data | Protocol-native supplemental data reusable within its recorded scope |
| Request diagnostics | Recorded structure and measurements, not a complete request replay |

## Extensions and content

| Term | Meaning |
| --- | --- |
| Plugin | Installation, identity, dependency, settings, and lifetime unit |
| Feature module | Composed plugin contributions for a capability |
| Composition root | Code that connects explicit services and contributions |
| SDK | Shared host/plugin declarations and interfaces |
| Public API package | Domain contracts shared with an implementation, not another plugin |
| Public provider | Host binding of a public package to its implementation and exports |
| Creation contract | Typed resource initialization input and identity |
| Action contract | Typed object operation for application or plugin code |
| Call contract | Typed request/result communication with declared scope |
| Event contract | Typed transient occurrence or snapshot notification |
| Object channel | Bidirectional object-scoped data stream |
| Reader | Bound observation facade |
| Executor | Bound facade that adds controlled mutation |
| Lifetime | Cancellation signal and owned cleanup scope |
| Top-level tool | Static operation directly declared to the model protocol |
| Resource tool | Operation selected for a linked resource through dispatch |
| Tool implementation | Resource-specific handler and result contract, with a target contract for structured tools |
| Target | Structured selection of content, scope, or view within a resource |
| Tool outcome | Final success, rejection, failure, cancellation, partial result, or unknown effect |
| Agent creation entry | Built-in domain adapter exposing resource creation to models |
| ContentRef | Reserved JSON value identifying immutable bytes |
| FileRef | Self-contained source resource address and locator, resolved into a byte stream only when consumed |
| Content lease | Temporary retention during drafts, work, or reads |
| Content root | Persistent ownership from a record, current value, or template |
| Presentation | Typed data interpreted by a compatible display consumer |
| UiText | A literal string or owned message descriptor |
| Skill | An instruction package read selectively by name |
| Reference URL | A `resource:`, `session:`, `agent:`, `skill:`, or `model:` string naming something to act on or mention; it grants nothing and may name nothing present |

## Providers and measurement

| Term | Meaning |
| --- | --- |
| Language model provider connection | Language protocol, endpoint, credentials, and callable language model list |
| Model target | Provider/model pair; the consuming service or selector supplies the model category |
| Provider preset | One-time template for a model connection |
| Model expression | Provider identity plus full service model ID |
| Role model target | Role with optional model and thinking overrides |
| Model role | Reusable model selection |
| Thinking level | Shared explicit selection mapped into protocol effort or budget |
| Compatibility pack | Finite declared adaptation, explicitly enabled |
| Reference price | Current rate used to estimate request cost |
| Account usage | Observed balance, quota, or rate-limit headroom |
| E2E output rate | Reported output divided by measured request duration |
| Web provider | Registered service type for search and/or page retrieval |
| MCP Host | Resource entry into the shared MCP server collection |
| Terminal idle | Shell prompt readiness, not proof that all jobs completed |
