# User-defined workflows

Asterism does not prescribe a workflow. You can start with one Agent and decide how it should approach a task, when to involve you, and how to check the result. If you add other Agents, you also decide who does what and how they exchange results.

## Shape how one Agent works

Suppose you ask an Agent to fix a bug that causes a report to omit the last day of the month. Keep the same model, project Directory, and tools. Here are three ways you could write the role instructions:

| Working style | Example role instructions |
| --- | --- |
| Work independently | Reproduce the problem, make the smallest change that fixes it, and verify the result. Bring scope changes back to me. |
| Plan together | Investigate the cause and show me the steps you propose. Wait for my confirmation before editing. |
| Teach as you go | Walk me through a failing example. Explain the tradeoff behind the fix and show me how to check it myself. |

These are alternatives you can try in a conversation. If you like how one works, save the instruction in an Agent role. Keep the details of this report in the task. If you often test date calculations, you could put your checks for month boundaries, leap years, and time zones in a skill that any of the three roles can use.

One role can also describe both planning and implementation. Try “Find out why the last day is missing and propose a fix. Leave the files alone for now.” Discuss the proposal, then say “Apply the fix we agreed on and check the end of February.” The Agent uses the conversation to interpret the same role instructions throughout. You can change direction without switching roles.

The same tools support all these approaches. Showing a plan makes the proposed work visible. Asking the Agent to wait sets an expectation for its behavior; it does not install an approval gate on file edits.

Asterism intentionally avoids splitting work into rigid built-in interaction modes—such as separate modes for discussing versus acting—whose purpose is to restrain a model. As models improve, hard-coded workflow modes add state to manage without adding real capability. When you want a softer boundary, set the cadence in the conversation or in an Agent role; when you want a real context boundary, control which resources are linked, or use a separate Agent with only the materials its part of the work requires.

## Expressing a workflow

| Element | What the user defines |
| --- | --- |
| Agent role | Lasting responsibilities and habits, such as when to plan, consult you, or verify results |
| Skill | A reusable method, task procedure, or handoff convention to read when relevant |
| Workbench arrangement | Participating Agents, material, capabilities, communication links, and views for following the work |
| Task instructions | The current goal, scope, deliverables, completion criteria, and decisions reserved for the user |

An Agent paradigm describes a general way to interact or organize work. A workflow can combine several such patterns using the capabilities plugins provide. For example, a continuing Agent can work directly with you while a Reactor handles incoming reports. Either can delegate a research question to a Subagent Pool. See [Choose how to work with Agents](working-with-agents.md).

Skills can describe detailed procedures because they are selected methods, not infrastructure contracts. A skill does not supply missing resources, executable capabilities, or permission to act.

Workbench layout has two aspects. The resource and link arrangement determines who can use which objects and communication routes. Card placement and open views help the user follow the work. Putting a reviewer card beside an implementer does not schedule a review, and drawing a resource link does not establish execution order.

A workbench template is useful for a recurring starting arrangement. Reusing that arrangement does not establish the new task’s goal, schedule its handoffs, or continue the previous conversation.

## Supervisor workflow with built-in Agents

A supervisor workflow assigns one Agent the communication and follow-through that the user would otherwise perform with another Agent. The supervisor advances the work through task clarification, progress investigation, feedback, and follow-up instructions within the user's delegated scope.

For example, the user can ask a supervisor to coordinate an implementation Agent until an agreed change is ready for the user's review. The implementation Agent performs the work; the supervisor maintains the goal and acceptance criteria, examines available progress and results, and requests corrections or the next increment. The user remains responsible for decisions they have reserved.

Both participants are ordinary built-in Agents. Supervision is an assigned relationship, not a special Agent type, a new paradigm, or privileged runtime control.

### Arrange participants and access

A user-defined setup can contain:

- A supervisor Agent with the objective, acceptance criteria, and responsibility for following through.
- A working Agent with the execution responsibility and the resources needed for its task.
- A communication route for assignments and follow-up questions.
- A return route for the working Agent’s reports and questions. Communication in one direction does not establish the reverse route.
- Notes or files for shared material when useful, linked separately to each participant that needs them.

The supervisor does not inherit the working Agent’s resources. If it needs to inspect the actual output, give it the corresponding resource access. Reading the worker’s account of its work is not equivalent to examining the underlying files or external service state.

### Define the supervision agreement

The user can specify the following in role instructions, a skill, or the initial task:

- The result to achieve and the evidence needed to consider it complete.
- Which assignments, clarifications, and corrections the supervisor may handle independently.
- Which decisions and external actions require the user's approval.
- What the worker should report, and when a blocker should return to the supervisor or user.
- When supervision ends, including completion, an unresolved blocker, or a user request to stop.

For example, a user might choose:

> Coordinate the implementation Agent for the agreed change. Handle routine clarification and ask for corrections against the acceptance criteria. Bring scope changes and commit requests back to me. Stop when the result is ready for my review or progress requires a decision only I can make.

This is example user instruction, not a harness rule. The supervisor's name or role does not grant additional access or turn its messages into user approval.

### Define evidence and follow-through

Input acceptance, task completion, and acceptance of the result are separate facts. A delivered assignment does not mean the worker finished, and a stopped response does not establish that the deliverable meets the criteria. Decide what evidence the supervisor should examine before declaring the work ready.

The user chooses the follow-up agreement: what the worker reports, who investigates missing progress, and when an unresolved question returns to the user. A role assignment alone does not install monitoring or recurring execution. Ongoing coordination depends on the availability of its participants and the capabilities chosen to support it.

This workflow reduces the user's routine relay work. It does not transfer reserved approvals or guarantee independent validation of the result; the user defines the evidence and review responsibilities.

## Other ways to divide responsibility

Builtin resources support different organizational models without requiring a new plugin for each one. A workflow defines how those participants carry out a particular task. Examples include:

- **Implementer and reviewer:** one Agent produces changes; another examines them against user-defined criteria and returns findings.
- **Parallel research and synthesis:** several Agents investigate separate questions, then another combines their reports. A Subagent Pool can serve bounded investigations; workbench Agents suit continuing conversations.
- **Planner and executor:** one Agent proposes or maintains a plan while another performs approved steps, with user-defined boundaries for replanning.
- **Peer collaboration:** Agents exchange findings directly without a permanent coordinator, using agreed responsibilities and a way to resolve open decisions.

In a [Router–Worker arrangement](../paradigms.md#routerworker-coordination), decide who assigns work, who evaluates results and how a question finds its way back to the right participant. Give each participant the resources and [communication routes](resources/agent-communication.md) it needs. For structured multi-task dependency tracking inside a session, builtin's [Project Board](resources/project-boards.md) tracks task prerequisites and targeted handoffs directly; additional plugins become useful when the arrangement needs runtime-enforced graph execution rather than conversational coordination.

## Built-in workflow skills

The bundled `builtin` plugin includes the following workflow skills. These are optional methods—not mandatory harness rules—that you can request explicitly, let an Agent select when appropriate, or override with your own skill of the same name:

| Skill | Best fit | How responsibility is divided |
| --- | --- | --- |
| `advisor` | Hard architectural or high-leverage decisions during direct work | Primary Agent keeps ownership and consults an `advisor` subagent (or advisory Workbench Agent) at key decision points |
| `supervisor` | 1-to-1 multi-turn delegation with ongoing follow-through | One planner/coordinator Agent directs another Workbench Agent and verifies actual deliverables |
| `swarm` | Large, under-specified, multi-track projects | Aligns hard constraints upfront, freezes blueprints in a `Note` (with optional design `Room`), orchestrates a `Board` DAG with parallel Workers and Reviewers |
| `parallel-research` | Bounded, read-only multi-angle investigation or review | Fans out independent read-only tasks across a `Subagent Pool`, cross-checks findings, and synthesizes one answer |

When Agents edit the same project, agree on who changes what and who checks the combined result. Agents can share a [Directory](resources/files-and-notes.md) for independent edits. If edits overlap, schedule them in sequence or use separate working copies and plan how to combine them.
