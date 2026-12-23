# Website Recipes: show what people can put together

Filed on 2026-12-02. Status: collect and validate recipes internally; defer the website section until its launch dependencies are released and the launch set is reproducible.

## Purpose

Start with a job someone is trying to do, then show the smallest Asterism arrangement that does it. The catalog should teach a handful of patterns people can adapt, not enumerate every possible combination or turn each workflow into a built-in feature. Published articles should be independently useful and shareable. They are examples of assembled work, not a public copy of the manuals or a second resource catalog.

For each candidate, record the user problem, any original inspiration and the specific idea it contributed, the resources and directed links, role instructions where relevant, released versus missing dependencies, and a concrete demonstration. State what changes if a component is replaced or removed. In public copy, lead with the outcome; cite the source in context and distinguish the borrowed idea from how Asterism assembles it.

## Launch dependencies

| Resource or capability | Current status and scope |
| --- | --- |
| Event Relay | Missing. Define a plugin resource that can receive notifications and forward selected events over a separate, directed link. A Chat currently submits inputs directly to receiving Agents; the Chat-to-relay and relay-to-Agent paths need to exist before publication. Preserve original attribution alongside relay attribution. Start with a small, inspectable routing decision and pass references before fetching full material where supported. |
| JEV | Proposed inexpensive decision engine for Event Relay. Confirm how it is configured and made available to a user, what context it receives, and how its decisions and usage are inspectable. Benchmarked behavior, not the model choice alone, supports cost or quality claims. |
| GitHub Events | Missing. Provide an installable resource for scoped GitHub event delivery with stable event and issue/PR references. Verify actual delivery to a Reactor in the Router role. A Chat or Todo List demo is useful internally but does not substitute for the advertised GitHub path. GitHub write actions are not required for the first recipe. |
| Todo List, Chat, Reactor, Agent, and Mesh | Verify [Reactor acceptance](todo-2026-12-22-reactor.md) and availability in the target release. Todo List notifications and Chat batches can reach exposed Agents and Reactors. Only Agents can receive Mesh messages. Router and Worker are roles in the intake recipe. |
| Goal supervision triggers and evidence | Agent communication, investigation, Notes, and Timer/Alarm exist. Agent turn-end is a transient builtin plugin event. A reusable automatic supervision setup still needs a verified way to select Worker checkpoints or observe turn-end, route them to the Supervisor, and inspect completion evidence. Only use the triggers a published setup actually provides. |

## Priority recipes

### 1. Let a lightweight relay read the noise, not the main Agent

**Job:** Watch a busy project chat but start the main Agent only when it can act or someone needs a decision.

**Arrangement:** `Chat notifications → Event Relay (JEV) → Main Agent`, using one-way notification links. The relay can ignore, group, or forward with the reason and relevant source references; it does not do the work or acquire the main Agent's tools. A precise signal such as an explicit mention can be handled deterministically; give JEV limited surrounding context for messages whose meaning depends on the conversation. Keep routine messages readable through Chat rather than adding them to the main timeline.

**Demonstration:** Replay the same sample chat through direct delivery and the relay. Include routine chatter, an explicit request, and an untagged decision request whose meaning is clear only in context. Show what reaches the main Agent, what was missed or forwarded unnecessarily, and the number and cost of model requests if measured. Do not claim a live relay while the application or session is asleep.

**Origin:** [Noegenesis Harness: script-gated wakeup](https://github.com/noegenesis-lab/harness) and its [action semantics](https://github.com/noegenesis-lab/harness/blob/main/.agents/specs/autonomous-wakeup.md#L94-L104). Borrow the split between event arrival and Agent activation, not the arbitrary-script scheduler or unloaded-session recovery. Blocked on Event Relay, event delivery links, and the JEV configuration described above.

### 2. Give several projects one intake without mixing their work

**Job:** Accept tasks from a shared list, chat, and GitHub without manually moving information between project sessions.

**Arrangement:** `Todo List / Chat / GitHub Events → Reactor (Router role) → Worker Agent`. Give the Reactor intake and communication resources, not every project's working tools. Use direct links in both directions for a local Worker. For a remote Worker, verify discovery and sending through a linked Mesh and arrange a separate return route, such as a shared Todo List completion notice. The Reactor is not a Mesh member. Each Worker has its own role, context, and linked Directory or other workspace resources. Each Reactor run starts fresh, so the Router uses source references and shared task state to find existing assignments; Workers return progress or outcomes through an explicit return route. Start with an agreed set of live Workers, not automatic session creation. Record how unassigned or unavailable work stays visible; a sleeping session loses Mesh membership and is not an automatic target.

**Demonstration:** Route two tasks from distinct sources to different Workers and send a follow-up on one item to the same Worker without opening a duplicate assignment. Show where the user can see work state and where each result comes back. Todo List and Chat can validate the arrangement internally before GitHub Events is ready; verify all advertised paths for launch.

**Origin:** DeepSeek Harness team's [*Exploring Super-agent Design*](https://x.com/DeepSeekHarness/article/2116857257245987236), especially the Router/Worker split, and the [research prototype](https://github.com/deepseek-ai/dsh-superagent-prototype). DeepSeek separates cross-task coordination from execution and describes direct subscriptions for follow-ups. Consider direct delivery to a known Worker's thread only after the basic recipe works. This is a local, visible composition, not a promise of DeepSeek's always-online service, cross-device execution, or automatic recovery. The complete recipe is blocked on GitHub Events; the final routing and task identity conventions are open.

### 3. Keep a Worker on a verifiable goal without typing “continue”

**Job:** Keep a long task moving and make “done” depend on evidence, not on a Worker ending its reply.

**Arrangement:** Give a Worker the tools to execute and a separate Supervisor Agent a durable goal (start with a shared Note or task), access to the relevant evidence, and a route back to the Worker. Wake the Supervisor on a meaningful checkpoint or an elapsed-time check, not on every tool call. Starting points are explicit Worker progress/end reports and a Timer or Alarm; evaluate an optional `AgentTurnEnded` adapter separately. The Supervisor checks evidence against a stated condition and either leaves the Worker alone, asks for a next step or corrects direction, accepts the evidence, or returns a blocker to the user. Stop on success, manual stop, a user decision, or a defined effort limit. Do not infer a stall from irregular turn intervals or declare success merely because a turn ended.

**Demonstration:** Use a migration with an explicit check. Show a misleading “done” report rejected because a check failed, then an accepted result backed by evidence. Include a real waiting or blocked case where the Supervisor should not repeatedly prod. A cheaper Supervisor and sparse checkpoints may reduce cost under request-based pricing, but compare billed model requests, including any extra requests from follow-ups, or tokens where applicable. Do not equate a turn or a long gap with one provider charge.

**Origins:** [Codex `/goal`](https://developers.openai.com/codex/use-cases/follow-goals) supplies the persistent, verifiable stop condition. [Claude Code `/goal`](https://code.claude.com/docs/en/goal) supplies a comparison for end-of-turn evaluation in one session. The [DeepSeek Super-agent design](https://x.com/DeepSeekHarness/article/2116857257245987236) separately describes a Watchdog. The Asterism pattern makes the Supervisor an independently configured, visible Agent with its own trigger, evidence access, and model. Validate the checkpoint and intervention loop before publishing it as automatic.

## Additional candidates

| User problem | Asterism assembly and demonstration | External method to credit |
| --- | --- | --- |
| Research a question across several evidence sources without crowding the lead's conversation. | Give a lead Agent a Subagent Pool, and explicitly link Web, Directory, or Manual to the pool as needed. Delegate genuinely independent questions, require source references in reports, then synthesize in the lead. Show one disagreement resolved against the underlying sources and explain when continuing Mesh Workers would be more useful than bounded tasks. Based on existing resources; verify end to end. | [Anthropic's multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system): parallel focused searches with their own contexts, followed by synthesis. |
| Draft an external reply in a focused context, then send it as a separate step. | Let a drafting Agent see only the needed material and a shared Note it writes to; the Chat stays with the person or a separate sender Agent. Show a person reviewing the exact draft and sending it, or handing the approved text to the sender. The point is a drafter whose context holds the material, not the conversation channel. This is a split of responsibilities, not an n8n-style per-call approval guarantee or a permission boundary. | [n8n human review for agent tools](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/): separate preparation from approval of an external action. |
| Try a second solution from an earlier decision without losing the first. | Use the session history branch to return to the shared decision. Give the alternatives distinct Directory paths backed by separate Git worktrees if editing files. Show both histories and independent diffs. History controls the context and recorded arrangement, not filesystem rollback. Based on existing capabilities; verify the setup starting from a clean repository. | [Claude Code checkpointing](https://code.claude.com/docs/en/checkpointing): revisit earlier conversation state; [Git worktree](https://git-scm.com/docs/git-worktree): separate working copies. |

## Publication gate

1. Maintain the candidate list here. Promote a case only after someone can reproduce the illustrated result from the current public stable release, with publicly installable dependencies and a stated minimum version if needed. Reproduce from a clean workbench, not just a developer checkout or an author's session.
2. Defer the Recipes navigation and landing page until Event Relay and GitHub Events are released and their intended paths are verified. Aim for at least three distinct, reproducible recipes before opening the section. Keep unfinished variants and names of unavailable resources in this internal plan, not as public recipe cards or “coming soon” steps. If choosing to launch a different set, make that a separate decision rather than silently substituting a demo for a missing dependency.
3. At launch, start with a bilingual index organized by the problem, with a stable page per recipe: result, short demonstration, minimal resource list and link directions, setup and success check, limits, and source credit. Link to the canonical resource guidance rather than duplicating it. Add a reusable session template only if users can actually obtain and use it with the described version.
4. Evaluate the first set on whether a reader can reproduce a result and adapt one composition to another job. Use that feedback to choose future entries; do not prebuild a combinatorial catalog, filters, or a recipe runtime.
5. The landing page has a separate multi-paradigm composition section (`website/src/components/Paradigms.astro`) built only from released resources: fan-out & synthesis, supervisor loop, router–worker, peer & blackboard, and event-driven scheduling, rendered with reusable website mock UI components (`website/src/components/mock/`). It is not the Recipes section and does not change this gate.

References for verification: [Agents and Reactors](../docs/manual/using/resources/agents.md), [communication and Mesh](../docs/manual/using/resources/agent-communication.md), [Todo Lists](../docs/manual/using/resources/todo-lists.md), [Messaging](../docs/development/messaging.md), [Agent runtime](../docs/development/runtime.md), [Session history](../docs/manual/using/sessions-and-history.md), and [website conventions](../website/README.md).
