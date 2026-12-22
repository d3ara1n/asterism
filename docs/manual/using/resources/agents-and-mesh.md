# Connect Agents directly or through Mesh

A workbench Agent is a continuing conversation with its own instructions and resource access. It can also be made available as a resource to another Agent. Mesh connects Agents point-to-point through a shared channel, including across sessions. Room provides a shared discussion timeline within one session. Choose a direct relationship when participants are already known, Mesh for cross-session discovery and direct messaging, and Room when several Agents in one session need a shared message stream with selective mention wakeups.

## Agent: a conversation, not a copy of the caller

Giving a coordinator access to a worker Agent lets it communicate with and investigate that worker through the supported operations. It does not merge their model contexts or give the coordinator the worker's directories, notes, or services. A worker's report is evidence of what it says it did, not direct access to its output.

The reverse communication route is independent. A coordinator can be able to send an assignment while the worker has no route for sending a report back. Make both relationships explicit when the work needs two-way communication. Shared files or Notes need their own access for each participant.

Being available as an Agent resource includes investigation of saved conversation records, not just delivery to an inbox. Consider that visibility when deciding who should be connected. Separate conversations provide separate contexts, but publication to another participant is a deliberate relationship.

Input acceptance, execution ending, and acceptance of the deliverable are separate events. A supervisor relationship requires an agreement about reports, evidence, and follow-through; the link alone does not schedule work or make a final response a verified result.

### Finding an earlier input

The conversation outline counts each input separately, even when several arrive during one turn. Open the counter to jump to an input anywhere in the conversation back to its compaction boundary. In longer conversations, search matches senders and input previews, including those outside the loaded portion. Browser find only covers content currently on the page.

Select the title above a long reply to return to its input. If only part of the chapter is loaded, the title still works but the reading progress fill is hidden until both ends can be measured.

### Attachments and local paths carry different information

Drop a file from your device onto the composer to attach its contents. To point the Agent to a file in a project on the computer running Asterism, insert a reference to the linked Directory and its file instead.

Moving a conversation to a different model can change how earlier attachments are used. The Agent can send supported media directly. For unsupported or individually oversized message attachments it prepares local paths the Agent can open through a Directory resource. A path by itself does not mean the model has read the file. Changing models does not change the original attachments in history.

### Running work is broader than a model response

An Agent remains active through its task, including waiting for tools or answers, retry delays, and automatic context maintenance. A pause in streaming is not by itself evidence that execution has ended. Stopping requests cancellation; the activity remains until the task and its cleanup have settled. Cancellation does not imply that the Agent needs your attention or that completed external effects were undone.

When context space runs low, **Context pruning** helps the Agent focus on relevant evidence. The model reviews completed tool calls and removes exchanges it judges redundant or irrelevant to the task. If every call still matters, the review succeeds with zero removals. The timeline shows how many calls were removed, and the model sees a brief reason in place of each removed call and result. The original tool cards remain intact. Returning to a point before pruning restores the earlier view for the model. Files and services keep their current state.

When the combined size of eligible attachments is too large, the Agent sends the most recent ones and replaces older files with descriptions. This applies to uploads and tool results together. It leaves the surrounding text and saved history intact. The Agent can use `context_recall` on a marked attachment to bring it back as a new result. That result competes for space with other recent files.

While a tool removal marker remains in its working context, the Agent can use `context_recall` to read the original tool input and recorded result. This does not repeat the action or undo pruning. A successful lookup can show an earlier failure, and a recalled observation describes the past rather than the current state. Once compaction replaces the marker, the original tool card remains in history but is no longer available through that reference.

If space is still tight or runs low again, the Agent compacts the conversation (**Context compaction**). Each selected checkpoint starts a new pruning cycle. When the full conversation is too large to review, the Agent skips pruning and compacts consecutive segments until the working context fits. Stopping preserves each completed checkpoint.

Choose **Compact context** from the Agent command palette to replace the entire current conversation with a checkpoint, even for a single message. The command skips pruning and keeps no recent messages verbatim. It can take several requests. When it succeeds, the conversation opens at the new checkpoint. New input stays queued. The notice reports the command’s outcome, not whether the earlier task is complete.

Compaction sends descriptions of attachments instead of the files themselves, including files returned by tools. This can help when accumulated images prevent a normal request from going through. The checkpoint can preserve observations already discussed but cannot analyze an unseen image. Send the relevant file again if the Agent needs its contents.

The compaction event marks when a checkpoint was created. A freshly loaded conversation shows the latest checkpoint at the start of the retained messages. The reading window stays in place during automatic compaction and when you change models, even if the model uses a different checkpoint. Expand a checkpoint to see its text when available. For opaque native checkpoints, the view identifies the protocol and model. Earlier original messages remain in session history. See [compaction settings](../models-and-agents.md#choose-how-to-compact-long-conversations) for the effects of switching methods or connections.

A tool's attention notice calls you to its occurrence, not necessarily to a blocked task. A question remains unanswered until it is answered, skipped where allowed, or cancelled through its interaction. Viewing the session or dismissing an enlarged question view does not resolve it, even when the session reminder has disappeared.

### Choosing a reply format

Ask for the comparison or explanation you need, such as “Show how wait times changed and put the measurements under the chart.” The built-in `markdown-ui` skill helps an Agent choose cards, tabs, charts, or expandable sections directly in a reply. You can also ask for the skill by name. For a custom interaction, such as moving a slider to recalculate a cost, use `widget` instead.

If you plan to paste the answer into an ordinary Markdown editor, ask for plain Markdown. Asterism renders Comark UI blocks in the conversation, but other readers may show the block syntax as text.

When a code block marks individual lines as added or deleted, its **Copy** button omits the deleted lines. To keep the change markers and both versions of the lines, share the excerpt as Markdown instead.

A Mermaid diagram shows its source while the Agent writes it. If the diagram cannot be drawn, the source stays available to read and copy. Hover over the warning beside **mermaid** or focus it with the keyboard to see the renderer's explanation. A shared image shows the source without the diagnostic.

### Sharing an excerpt is different from publishing an Agent

A shared excerpt is a static artifact for someone to read outside the workbench, not a connection to the Agent. It does not give its recipient access to the conversation's records or resources. The excerpt keeps the selected messages as they were when sharing opened; later output does not update it. This makes it useful for showing a question and its answer without publishing the full working context.

The image is laid out independently of the Agent card, so a narrow workbench view need not produce a narrow image. It remains one long image rather than a set of pages. Extremely long excerpts can exceed the browser's image limits; a smaller selection or Markdown is more suitable in that case. Sharing includes input text and final replies, not the execution trace. Each message can carry its time, and for a final reply the model plus turn measurements (cache hit rate, output speed, and duration). The model appears by its configured display name (or upstream ID if unconfigured); provider names, IDs, and endpoints never appear. Details start visible and can be toggled for both image and Markdown exports without persisting the choice. Attachments remain names rather than embedded contents. Remote images and site icons are fetched when the preview opens and embedded in the image, falling back to a failure label or globe icon when unavailable. Internal references render as labels in the image; Markdown retains their original workbench syntax, which is not a public link.

An image captures the visible state of the share preview. Select the tab or expand the details you want the recipient to see before copying or saving. Markdown keeps the source of all the sections, including those not visible in the image.

On desktop, each widget starts as a separate instance in the share preview. Adjust its controls to share several settings without changing the original conversation. Removing the widget's message from the selection or closing the preview discards those adjustments. Markdown keeps the original widget source.

### A default role is a starting choice

The default role selected in Agent settings is the starting choice for a new conversation on the home page, not a policy for every Agent. Choosing a different role for one conversation does not change that preference, and changing the default does not reconfigure existing Agents. The selected role supplies its instructions and model role; the default preference does not maintain a separate copy of those settings. The factory default (`general`) includes brief guidance to reuse linked resources and check the creation catalog, and is reserved for user-created conversations unless you allow assistant use; custom configurations can still leave role instructions empty.

Disabling the selected role, or deleting or renaming a selected custom role, leaves its default reference unavailable rather than silently switching to another role. Choose a new default in settings, or select an available role for the conversation before sending.

## Mesh: access and membership are different directions

A new Mesh has no selected channel. Use its card to select an existing channel or create and join a new one. Participating sessions can use separate Mesh resources with the same channel selection. Merely giving them similar card titles does not establish a shared channel.

Include a connected Mesh in a template when new sessions should use the same channel. The template keeps the channel selected when you save it, even if the source Mesh later switches. It does not copy task descriptions. If the saved channel was deleted, the new Mesh starts disconnected. Include the Agents and their links in the template if they should be able to use the channel or appear as members.

Making the Mesh available to an Agent lets it discover available channels and use the selected one. The channel directory does not reveal members of other channels. Making an Agent available to a connected Mesh publishes the Agent as a member that other channel users can discover, message, and investigate. These directions are independent. An Agent can receive a message without having access to the Mesh needed to reply through it.

Agents can change the connection only if you enable that option in the Mesh card's connection settings. Enable it when Agents should choose where to collaborate; leave it off when you want the channel to stay under your control. A switch or disconnection affects everyone using or published through that Mesh. Templates do not carry the permission to change the connection.

Membership does not share the member's underlying resources or turn the channel into one shared model context. Pass relevant findings deliberately and give participants separate access to material they must verify. Publication also permits supported investigation of saved records; it is more than opting into notifications.

### Membership follows live relationships

Hiding a Mesh card does not leave the channel. Switching its selected channel changes where its exposed Agents participate while retaining the workbench links. Removing an Agent's last exposure path to the channel, sleeping its session, or archiving it removes that membership. Waking or restoring the session rebuilds membership from the restored relationships.

Deleting a channel, including the last one, disconnects every Mesh using it across all sessions. Their workbench links remain, but no Agents are moved into another channel. Select a channel on each Mesh you want to reconnect.

An in-progress request uses the channel and members captured when that request began. Deletion, a channel switch, or a link change takes effect for subsequent requests.

Names and numeric disambiguators identify current members, not permanent identities for future assignments. When membership changes, establish the current recipient rather than assuming an old name-and-number pair is a durable address.

### A task description is not an Agent configuration

Descriptions saved through a Mesh describe an Agent's work on that Mesh resource. They do not replace its role instructions or grant additional capabilities. One Agent can be exposed through several Mesh resources, and channel listings can combine its descriptions. Use those descriptions to help participants find relevant collaborators, while keeping responsibilities and completion criteria in the actual task agreement.

## Room: shared session discussion with selective wakeups

A Room belongs to one session and stores both its messages and topic changes as session timeline records. It does not bridge across sessions. Rewinding history or switching branches restores the Room's messages and topic to that branch's timeline; a read cursor captured on another branch becomes invalid and requires a fresh read.

Access to a Room and membership in it are independent link directions. Making a Room available to an Agent lets it read the full conversation, list members, post messages, and update the topic. Exposing an Agent to a Room registers it as a member that can be discovered and woken by mention.

Posting to a Room never broadcasts to every member. All Agents with access can read every message incrementally, while notifications are delivered only to exposed member Agents whose title matches an `[Name](agent:<name>)` reference outside Markdown code blocks or inline code spans. If multiple exposed members share that title, all of them are notified; referencing yourself or an Agent that is not exposed to the Room leaves the message posted without sending a wakeup notification. Templates copy the Room resource and its links without copying its conversation history.

### Jump to a specific turn or Room message

Agent messages and Room messages offer **Copy as reference**. Clicking a copied message reference focuses the card or open island, loads the surrounding history window if needed, and scrolls to highlight the target. Asterism shows a notice instead of scrolling only when the target belongs to another timeline branch, does not exist, or lies before the Agent's current context compaction boundary.
