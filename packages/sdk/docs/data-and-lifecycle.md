# Own data and work over time

Choose storage and lifetime from what a value means. Current values, historical facts, preserved bytes, and running processes answer different questions and have different owners.

## Choose what to preserve

Current data answers what is true now. History explains what happened. A counter might keep its latest value and record each increment; a document editor might promise a restorable body at each revision. Make restoration an explicit domain operation rather than promising it just because something is recorded.

Keep plugin-wide data with the plugin and transient interface choices with the view. Keep business state separate from host identity and presentation. A domain field called “title” need not be the card title, and a domain identifier need not be the host resource identity.

A template copies setup that remains meaningful under new identities. It may reuse a note's body or an Agent's configuration, not their running work. Decide which saved values should carry over and what a copied address shares rather than clones. When a resource's reusable template data must be derived from live state or history (such as a timeline-backed Note's current text), implement `template.capture` on the resource definition to supply the captured creation data. Decide whether a new object needs the original title or one derived from the new task.

## Commit facts, then observe them

Finish asynchronous preparation before committing related facts together. If an operation must be visible while pending, give it one durable identity from submission to final outcome. Keep progress transient unless it has lasting domain meaning.

A snapshot fixes the evidence being read, not the destination of future writes. Reuse it for related queries that need a common basis. Notifications are prompts to observe: read current state for a current-state consumer, and use durable facts if missing an event during downtime changes the result.

Read another domain's history through its original public contract. Unreadable evidence is not absent evidence. Restoring an object's current presence does not mean it was just created; observe committed creation facts for historical reactions and attachment lifetimes for present work.

### Read the latest matching record

Use `snapshot.records.index` for metadata such as the ID, timestamp or pending state. Both runtime and renderer snapshots return metadata synchronously without fetching or decoding bodies. With `edge: "last"` the default limit is one; an empty result leaves `latest` undefined. For example, to find the last change made by one resource across two contracts:

```ts
const [latest] = snapshot.records.index({
  edge: "last",
  scope: "timeline",
  source: resource.id,
  contracts: [ItemAdded.id, ItemRemoved.id],
});
```

“Last” means append order, not the largest timestamp or the last ID supplied in a filter. `timeline` follows the selected branch; `session` includes other branches up to the snapshot's saved position. `from` (inclusive) and `before` (exclusive) delimit the scope before filtering by source, group, contract or ID. Set `limit` to read a larger tail page in append order.

Use `records.last(contract, query)` for the decoded body of the last match for one contract. The renderer awaits that read. An undecodable match returns `unknown`, not an older record. A pending operation can complete without a new ID, so a view tracking outcomes must also check pending records on the next snapshot.

## Evolve a saved format without changing the fact

Use a codec when the current stored representation differs from what domain code should see. Check that round trips preserve meaning. If a distributed encoding needs to change, prefer a startup migration over keeping old encodings in the codec, even when those encodings are easy to decode. A migration converts the saved data before plugin setup so ordinary readers and writers need only the current format.

Declare migrations in the plugin's storage entry with `defineStorage`. Private JSON and SQLite files, timeline records, and current data are separate stores. If the meaning of a historical fact changes rather than just its encoding, give the new fact a new contract instead of rewriting the old one to mean something it did not.

Version private formats independently of session history. A record group is for owned timeline contracts that must evolve together. The host persists the group's canonical contract set alongside its version and rejects removed contracts, cross-group moves, same-version membership changes and upgrades that add a contract with existing rows. Give existing independent contracts their own group, and introduce a brand-new contract into an existing group only when advancing its version.

To rename the contract of an unchanged fact, list the current ID in `contracts` and dedicate one version step to `rename`, with the old qualified ID in `from` and the new qualified ID in `to`. Both belong to the same plugin and group. The destination must be unused. Keep published rename steps in the migration chain and never reuse an old name. Preparation derives reserved names from those steps; the registry stores only the current contract set. The host changes only the contract ID. Payload steps before the rename receive the old ID; steps after it receive the new one. Unregistered records start at version 1 under the original names.

Single-record transforms receive `(contract, data, context)`. For a stored reference, `context.parentId(id)` reads the parent of that record in the same session, including on inactive branches. It returns `null` at a root and throws for an ID outside the session. Append order alone does not identify a record's predecessor on its branch.

For a reference encoded as a one-based session sequence, `context.recordAt(sequence)` returns the owning plugin's contract and data at that position. All branches and writers count toward the sequence. An absent position or another plugin's record returns `null`. The read sees conversions already applied, including earlier rows of the same step.

Convert only the recorded data, using rules tied to the old format rather than today's business defaults. Preserve source, position, and the content the fact retains. Migration changes the persisted format; readers remain responsible for interpreting and validating the content. Do not revise past decisions, recreate resources, or repeat external effects.

Use a `current-data` group when related current-data contracts must evolve together. A step replaces the group's encoded entries in one session, object, or template-object scope; the scope argument distinguishes those cases. Keep old contract IDs in the declaration while they are inputs to supported migration steps. A template may contain only a subset of the live fields, so output only entries that should still be reusable. A step may move or remove existing content references within its scope, but cannot introduce a new one. The host updates references and the version together with the data.

Use a `resource-state` group when a resource's persisted creation payload (`resource_created.data` and template `object.data`) must evolve alongside its associated `current-data` contracts in one atomic step—for example, moving a field from current data into creation data or timeline records. Each step receives the resource's creation data and current-data entries for an object or template scope, returns the updated creation data and current-data entries, and obeys the same content-reference conservation rule.

Test the conversion with a real old-format fixture and an expected encoding. Include records on alternate paths and retained content when relevant. Check that a second startup leaves the prepared data unchanged and that an interrupted or failed upgrade has a recovery path. Do not assume independent stores upgrade as one transaction; the plugin may remain unavailable while a previously prepared store is already on the new version.

## Separate addresses from preserved bytes

Use a file reference when the consumer should decide whether and when to read current external content. Use retained content when a record or export must still mean the same bytes later. Passing an address does not preserve a version or confer access.

Keep retained references in the saved encoding and transfer ownership before closing temporary scopes. A reference synthesized only when reading cannot preserve bytes that were never retained.

## End work with its owner

Choose the owner by asking who needs the result and what must stay alive until the work ends.

| Need | Use | Example |
|---|---|---|
| A result or failure from work that depends on the current timeline path | Await `object.withBusy(work)` and handle its rejection | Compute a result against the current branch and commit it before releasing the hold |
| Background work that outlives the initiating call | `plugin.tasks.start(key, run, options)` | Supervise a resource's external process independently of its card |
| Cleanup when an owner goes away | `lifetime.defer(cleanup)` at acquisition | Unsubscribe a resource listener on detach or close a shared pool at plugin shutdown |

Task keys are shared across the plugin. Include the resource identity when different objects can run the same operation independently. `start` checks the plugin context and object owner before checking the key. For example, a resource that has left the current path can cause a synchronous exception even if the key is occupied. Handle that exception separately from a `false` return, which means the key is occupied or the task host is closing.

A `true` return means accepted, not completed. If users need an outcome, publish it from the work itself. Cancellation before the callback starts can skip its `finally`, so register cleanup for previously acquired resources with their owner instead.

Bind background work to its resource with `options.object`. Keep the default timeline hold when the work depends on the current path. For an external service that can survive a change of path while its resource remains present, set `affectsHistory: false`. The host still cancels the task when the resource leaves and waits for it to finish. Pass the task's own signal to the I/O it controls. Neither `cancel` nor a timeout forces the callback to return.

Keep shutdown dependencies in one direction. An object-bound task must be able to finish before the object's deferred cleanup runs. For the same reason, arrange session archival from an independent management operation. Even without `force`, an archive can proceed while a task holds no timeline position and then wait for that very task to exit.
