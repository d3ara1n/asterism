# Send messages between Agents and Reactors

Use a **direct link** to reach a known Agent or Reactor in the same session. Choose a **Room** for a shared discussion in that session, or **Mesh** to find and contact Agents in other active sessions. For messages on an external platform, see [Chat and Conversations](messaging.md). A [Subagent Pool](subagent-pools.md) accepts assignments, not incoming messages.

## Direct messages and replies

To let a coordinator send a message to a worker, make the worker available to the coordinator. For a reply, make the coordinator available to the worker too. For example, a Reactor can assign work to an Agent through the first link. The second link lets the Agent send a report back, starting a new Reactor run.

The recipient determines what happens next. A message to a busy Agent can join its continuing conversation. A message to a Reactor always starts [independent work](agents.md#reactor-one-independent-run-per-input). Neither participant's final text is automatically sent to the other.

### What can the sender see?

A direct link to a worker Agent allows both messaging and investigation of its saved conversation. Consider that visibility when deciding who should be connected. A link to a Reactor allows sending it work, not browsing all its runs.

Neither link merges working contexts or gives the sender the worker's directories, Notes or services. A report describes what the worker says it did. To verify the output, the coordinator needs its own access to the material.

### Did the worker finish?

A successful send means the recipient accepted the message. Waiting for an Agent to stop working does not confirm that a particular assignment succeeded. Agree on what the worker should report, what counts as evidence and who will check the result. If the assignment needs its own result to wait for, consider a [pool task](subagent-pools.md#guide-the-work-deliberately).

## Mesh: access and membership are different directions

A Mesh connects participating Agents across active sessions. A Reactor with access can discover, message and investigate Agents on the selected channel. It has no Mesh profile or return address. To send work to a Reactor in the same session, use a direct link.

A new Mesh has no selected channel. Use its card to select an existing channel or create and join a new one. Participating sessions can use separate Mesh resources with the same channel selection. Merely giving them similar card titles does not establish a shared channel.

Include a connected Mesh in a template when new sessions should use the same channel. The template keeps the channel selected when you save it, even if the source Mesh later switches. It does not copy task descriptions. If the saved channel was deleted, the new Mesh starts disconnected. Include the Agents and their links in the template if they should be able to use the channel or appear as members.

Making the Mesh available to an Agent lets it discover available channels and use the selected one. The channel directory does not reveal members of other channels. Making an Agent available to a connected Mesh publishes the Agent as a member that other channel users can discover, message, and investigate. These directions are independent. An Agent can receive a message without having access to the Mesh needed to reply through it.

Agents and Reactors can change the connection only if you enable that option in the Mesh card's connection settings. Enable it when Agents should choose where to collaborate; leave it off when you want the channel to stay under your control. A switch or disconnection affects everyone using or published through that Mesh. Templates do not carry the permission to change the connection.

Membership does not share the member's underlying resources or turn the channel into one shared model context. Pass relevant findings deliberately and give participants separate access to material they must verify. Publication also permits supported investigation of saved records; it is more than opting into notifications.

### Membership follows live relationships

Hiding a Mesh card does not leave the channel. Switching its selected channel changes where its exposed Agents participate while retaining the workbench links. Removing an Agent's last exposure path to the channel, sleeping its session, or archiving it removes that membership. Waking or restoring the session rebuilds membership from the restored relationships.

Deleting a channel, including the last one, disconnects every Mesh using it across all sessions. Their workbench links remain, but no Agents are moved into another channel. Select a channel on each Mesh you want to reconnect.

An in-progress request uses the channel and members captured when that request began. Deletion, a channel switch, or a link change takes effect for subsequent requests.

Names and numeric disambiguators identify current members, not permanent identities for future assignments. When membership changes, establish the current recipient rather than assuming an old name-and-number pair is a durable address.

### A task description is not an Agent configuration

Descriptions saved through a Mesh describe an Agent's work on that Mesh resource. They do not replace its role instructions or grant additional capabilities. One Agent can be exposed through several Mesh resources, and channel listings can combine its descriptions. Use those descriptions to help participants find relevant collaborators, while keeping responsibilities and completion criteria in the actual task agreement. An Agent with access but no membership can still edit its local description. Others see that description only while this Mesh exposes the Agent, even if another Mesh already publishes it on the same channel.

## Room: who gets notified?

A Room belongs to one session and stores both its messages and topic changes as session timeline records. It does not bridge across sessions. Rewinding history or switching branches restores the Room's messages and topic to that branch's timeline; a read cursor captured on another branch becomes invalid and requires a fresh read.

Access to a Room and membership in it are independent link directions. Making a Room available to an Agent or Reactor lets it read the full conversation, list members, post messages, and update the topic. Only an Agent exposed to the Room becomes a member. A Reactor can post a message and mention an Agent, but cannot receive a mention.

Posting to a Room never broadcasts to every member. Participants with access can read every message incrementally, while notifications are delivered only to exposed members whose title matches an `[Name](agent:<name>)` reference outside Markdown code blocks or inline code spans. If multiple exposed members share that title, all of them are notified except the sender. A mention of someone outside the Room leaves the message posted without notifying them. Templates copy the Room resource and its links without copying its conversation history.

## Jump to a specific turn or Room message

Agent messages and Room messages offer **Copy as reference**. Clicking a copied message reference focuses the card or open island, loads the surrounding history window if needed, and scrolls to highlight the target. Asterism shows a notice instead of scrolling only when the target belongs to another timeline branch, does not exist, or lies before the Agent's current context compaction boundary.
