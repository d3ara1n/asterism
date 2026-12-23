# Object model

This document owns domain semantics. TypeScript declarations, database schemas, and tool argument shapes remain in source.

## Workspace and session

A workspace owns global configuration, capability providers, folders, sessions, templates, and application data. Its storage directory grants no implicit model access to files.

A session is the time and space of ongoing work: its history and workbench. Its generated ID is identity; its title is presentation. Home has no session identity. A plugin-provided entry assembles a session and supplies its initial title, or the host creates one from a template. Session creation must not require a conversation message or an Agent resource.

Each session owns one history tree and an execution cursor. Builtin conversations project that tree's current timeline rather than storing an independent message array. Other paradigms own their conversation representation. A session can exist without an agent.

A session can be active, sleeping, or archived. Sleep and archive use the same resource-unavailability boundary with separate lifecycle reasons. Both end resource runtime lifetimes, including subscriptions, Mesh membership, background jobs, and deadline registrations, while retaining saved state, history, configuration, and links. Runtime resource reads and calls (`session(id)`) reject sleeping and archived sessions; catalog listing (`sessions.list()`) and persisted inspection metadata remain separately available without waking runtime objects.

Creation and restoration start a fresh inactivity interval. An explicit open renews it and restores sleeping resources. The workbench holds a session open while viewing it. Background work and passive watches, including SDK progress subscriptions and the desktop Dynamic Island, neither renew attention nor prevent sleep once the work settles. Subscriptions end when the session deactivates. Reads of saved identities and history require no live projection. Keep-awake prevents automatic sleep only.

An automatic-sleep failure is logged and suspends further automatic attempts for that session until the user opens it again or the application restarts. Other sessions continue to follow their deadlines. Replanning or changing the sleep threshold does not retry the failed operation.

Automatic sleep, archival after continuous sleep, and recycle-bin retention are independent preferences. Automatic archival is opt-in and uses the recorded start of sleep, including intervals already underway. Only archival starts recycle-bin retention. Startup collection permanently deletes expired archived sessions with their dependent rows and content roots. Restoring an archived session clears its unavailability and reattaches resources; external instances initialize from saved state rather than resuming suspended processes.

## Folders

A folder is a workspace-owned grouping of sessions and templates with a name and a palette color. Membership is optional: a session or template either belongs to one folder or to no folder, and no folder is a normal state rather than a missing assignment. Folders hold no session content, grant no access, and are independent of Agent paradigms.

The entry that creates a session may name its folder; the folder must exist when the session commits. A session started from a template lands in the template's folder. Moving a session or template changes only its membership and records nothing in session history. Deleting a folder keeps its members and leaves them without a folder.

## Workbench templates

A template is workspace-owned static data: selected resource types, reusable titles, creation data, explicitly selected object-scoped current data, links, card arrangement, and an [initial object-island layout and focus](workbench.md#islands). Resources opt into this copying behavior and declare their reusable current-data contracts. A resource may also declare title generation for template instances: saving then omits its title, and each instance receives a generated title. Resources without this declaration retain their saved titles. A template contains no conversation history, session-scoped current data, private files, canvas viewport, local panel state, or running external instance.

Saving captures current values independently of later source changes. A resource may declare a template capture callback to derive its saved creation state from the current timeline path instead of copying its original creation record verbatim. Instantiation creates a session and fresh resource identities in one transaction, independently of the selected Home entry or an initial conversation. Internal object references in the template’s relationship structure and initial object-island layout map to new identities; arbitrary domain JSON retains its values.

The host validates resource availability, template support, creation data, declared current data, and link eligibility. Saved data that the installed resource no longer accepts fails explicitly. The host initializes objects from saved data without rerunning creation forms or handlers. Failure rolls back the transaction. New history records object creation and links.

Templates independently retain the immutable bytes referenced by their saved data. Deleting a template does not affect sessions already created from it.

## Builtin Agents

Builtin exposes continuing Agents, Reactors and Subagent Pools as workbench resources. A Reactor run and a pool task are work within those resources, not separate objects to link. The [Agent execution model](agent-model.md) distinguishes resource access from the timeline used for a request. Other paradigms need not represent their participants as resources.

Agents have no intrinsic parent-child hierarchy. Collaboration composes creation, links, and communication. Creating another agent does not change the caller's resource access.

An explicit creation title supplies the initial name; otherwise the built-in Agent chooses a display name once. Agents created from templates always generate a random display name, including when the source agent was explicitly named. Display names can repeat and do not identify operation targets.

System instructions belong to the request environment. The timeline stores actual input and output records, not a second copy of the environment.

## Resources and current data

A resource has stable identity, type, lifecycle, and presentation. Tools independently declare which resource types they support. Resource definitions contain neither a tool catalog nor a tool policy.

Creation establishes identity, initial data, history, and optional links together. A resource’s static display descriptor supplies its type name and icon independently of its current data or card renderer.

Resource titles belong to the timeline. Renaming appends an event, and each branch reconstructs the title from its own path. Identity, type, links, creation data, and external locators remain unchanged. Frontend and tool operations share the host rename mechanism; tool targets must belong to the request's captured linked resources.

Resource categories differ in what Asterism owns:

| Category | Owned state | Historical behavior |
| --- | --- | --- |
| External reference | A path or other locator | Inspection reads current external state |
| Self-contained object | Current domain data | Historical reconstruction requires explicit records and projection |
| Builtin Agent | Configuration selection and controller state | Conversation projects the current session timeline |
| Reactor | Configuration and live scheduling | Grouped records retain individual runs, not a resumable queue |
| Subagent Pool | Live task management | Delegations retain outcomes, not live task timelines |

Current session and object data is scoped by typed data contracts. Saving it does not append a historical event. Cursor changes and branches do not copy or restore these values.

Notes store their creation text and timeline-recorded changes, and Project Boards fold task state from creation and change records, so branching and rewinding reconstruct their state along the selected path. External files remain external. A URL is input to a capable resource, such as the built-in Web resource, rather than an implicit new object.

## Cohesive state and behavior

Domain owners define the information and operations needed to understand and use an object. Resource implementations project model-facing state, and tool implementations define supported operations and their contracts. Cohesion follows ownership rather than physical co-location: shared tools can serve multiple resource types without moving tool catalogs or policy into resource definitions.

The host composes these contributions through generic interfaces. It handles identity, links, visibility checks, and dispatch while leaving the meaning of resource-specific state fields to the resource implementation. Model-facing information is an intentional projection, not a dump of saved state or a reconstruction from unrelated outputs.

Notifications and discovery have distinct purposes. A link notification identifies the resource and the relationship change. A resource listing supplies identity and resource-provided state without tool definitions. Individual inspection supplies resource state and expands the capabilities available in the request's captured scope. Listing and inspection use the same state provider rather than maintaining separate descriptions.

Operation results describe the operation that occurred; historical records preserve what was observed then. Instruction documents provide instructions with source attribution. These outputs may legitimately repeat an identity or locator, but they are not substitutes for resource discovery. Consumers obtain resource state and capability contracts through discovery rather than inferring them from document paths, logs, or incidental prose.

## Resource presence and removal

The current timeline determines resource presence. Creation or cursor movement can make an identity appear; removal or moving before its creation can make it disappear. Presence is independent of which session or card the user views.

An identity present in both old and new projections retains its lifetime. Reappearing objects use saved identity, creation data, and current data; their provider initializes any external instance.

Removal requires the target's own busy work to finish. A successful removal immediately records the intent and removes the object and its incoming and outgoing links from current discovery. Other requests already holding those relationships can finish using the instance. Their operations may record facts after the removal event. Historical records and external files remain.

The resource lifetime handles cleanup of owned external instances. Logical removal cancels the object's managed tasks and model requests. Borrowed tool operations retain their captured capabilities; final disposal waits for incoming and outgoing request holds, then ends remaining work and attachment cleanup. While it waits, the workbench can show an inert dashed card; this runtime projection does not restore the object's logical presence. Restart reconstructs presence from history without recreating removed instances. Hiding a card does not end its lifetime.

Pending unlink and removal are workbench-managed states derived from historical intent, active request holds, and unfinished disposal. They require no separate persistent pending records. Resource busy state marks work that requires timeline protection. Requests can hold resources without blocking history movement. History movement waits for busy work and pending cleanup, including disposal after the last hold is released.

## Directed links

A link points from the resource being made available to its receiver. The receiver’s resource type declares whether it accepts links. Endpoints must be distinct resources in the same session’s current path.

Opposite directions are independent links with independent history. Runtime operations also check tool support, external policy, and captured request access. Card identity, location, and visibility do not determine those checks.

Requests hold each captured relationship until their work finishes. A disconnected relationship with outstanding holds is displayed as a dashed link with its hold count; it grants no access to new requests. Relationships are identified by their endpoints. A later attachment makes the relationship available again without discarding outstanding holds from earlier requests. Ordinary links without request holds disappear immediately.

## Tools and saved results

A tool contract owns its identity, meaning, input kind, description, and shared usage guidance. A structured resource tool shares an argument schema across implementations, while each implementation defines the target schema for selecting content, scope, or a view. A freeform tool defines a text contract in its guidance. Each implementation can describe its own parameters and receives the text unchanged without a separate target. A top-level tool declares its input directly, without a resource implementation.

Resource tool names express operation semantics. Across resources that expose the same tool, its meaning and shared input contract remain consistent; selection within the resource, execution behavior, and results belong to the implementation. Distinct operation contracts use distinct names. Domain qualifiers describe the operation's scope, not the package or file that declares it.

Inspection exposes the input kind and the information that a direct call needs: guidance and, for structured tools, the argument and target schemas. Structured input errors identify the failing field within `args` or `target`. A misplaced-field hint uses only the selected implementation's schemas, and rejection never rewrites the input.

The result contract is independent of the input kind. Direct model calls receive the tool's model projection; scripts consume encoded result data. The inspection schema view exposes that encoded result schema for either input kind.

An operation’s saved outcome identifies the implementation actually used and the relevant resource at that time. Historical rendering uses those facts even if the current resource or implementation disappears. Unknown data remains available through fallback presentation.

Tool results are records, not a separate artifact entity or a general audit log. Each result carries the data its consumers need: the recorded data serves views and scripts, while the model projection is derived from it separately. A diff is a user-facing view of a text change, not part of the model's write receipt.

For an operation that changes state rather than retrieving information, including writing supplied content, the model projection should be a short, reliable receipt. Report the actual outcome and any new facts the model needs for further calls, such as a created identifier, a resulting deadline, or fresh edit anchors. Do not echo the submitted input or attach display data such as a diff. On rejection, partial success, or uncertain effect, preserve what is known about the outcome and the information needed to recover; brevity must not imply success or safe repetition.

## Views

A card is a view of an object. Position, folding, visibility, size, and viewport are view state outside the history tree.

Agent cards show the current timeline. History browsing and branch selection belong to the history panel.
