# Use an Agent conversation or a Reactor run

An **Agent** keeps one conversation open for follow-ups. A **Reactor** keeps its settings and links but starts fresh for each incoming message or event. For help choosing between these and a delegated task, see [Choose how to work with Agents](../working-with-agents.md).

## Agent: continue a conversation

Use the Agent's composer to ask a question, correct work in progress or queue a separate turn in the same discussion. [This turn and Next turn](../getting-started.md#choose-when-to-send-a-message) control when the Agent sees the message. Neither starts a new conversation. Messages from peers and resource notifications can join the current work.

A conversation keeps its own history even if another Agent has the same role. To involve a second participant, [connect the two resources](agent-communication.md#direct-messages-and-replies) and share the material each one needs.

### A default role is a starting choice

The default role selected in Agent settings is the starting choice for a new conversation on the home page, not a policy for every Agent. Choosing a different role for one conversation does not change that preference, and changing the default does not reconfigure existing Agents. The selected role supplies its instructions and model role; the default preference does not maintain a separate copy of those settings. The factory default (`general`) includes brief guidance to reuse linked resources and check the creation catalog, and is reserved for user-created conversations unless you allow assistant use; custom configurations can still leave role instructions empty.

Disabling the selected role, or deleting or renaming a selected custom role, leaves its default reference unavailable rather than silently switching to another role. Choose a new default in settings, or select an available role for the conversation before sending.

### Finding an earlier input

The conversation outline counts each input separately, even when several arrive during one turn. Open the counter to jump to an input anywhere in the conversation back to its compaction boundary. In longer conversations, search matches senders and input previews, including those outside the loaded portion. Browser find only covers content currently on the page.

Select the title above a long reply to return to its input. If only part of the chapter is loaded, the title still works but the reading progress fill is hidden until both ends can be measured.

While you read earlier messages, select **Latest output** to return to the end. The light around the button means the Agent is still working. When work ends, the light goes out without moving your reading position. In **Settings → Conversation → Execution indicator**, choose a different light on the button or move it to the top of the composer.

### Attachments and local paths carry different information

Drop a file from your device onto the composer to attach its contents. To point the Agent to a file in a project on the computer running Asterism, insert a reference to the linked Directory and its file instead.

Moving a conversation to a different model can change how earlier attachments are used. The Agent can send supported media directly. For unsupported or individually oversized message attachments it prepares local paths the Agent can open through a Directory resource. A path by itself does not mean the model has read the file. Changing models does not change the original attachments in history.

### Images in replies

Ask the Agent to show a screenshot or an uploaded image in its reply. Select the image to open the viewer, zoom in or save a copy. An image from a saved attachment shows what was captured, even after a browser tab closes. A Directory image reads the current file, so opening it later can show a different version.

A plain link opens the source on request. An embedded image loads a thumbnail when the reply finishes. If the source is unavailable or cannot be previewed, the reply shows a link instead. Displaying an image does not itself send the image to the model.

### Running work is broader than a model response

An Agent remains active through its task, including waiting for tools or answers, retry delays, and automatic context maintenance. A pause in streaming is not by itself evidence that execution has ended. Stopping requests cancellation; the activity remains until the task and its cleanup have settled. Cancellation does not imply that the Agent needs your attention or that completed external effects were undone.

A tool's attention notice calls you to its occurrence, not necessarily to a blocked task. A question remains unanswered until it is answered, skipped where allowed, or cancelled through its interaction. Viewing the session or dismissing an enlarged question view does not resolve it, even when the session reminder has disappeared.

### Why is earlier work missing from the Agent's current context?

The Agent can keep working after old messages leave the model's immediate view. A recorded exchange and what the model sees now are different. For a previous decision or tool result, [Session Manager](session-manager.md) can search saved records if it is available.

When context space runs low, **Context pruning** helps the Agent focus on relevant evidence. The model reviews completed tool calls and removes exchanges it judges redundant or irrelevant to the task. If every call still matters, the review succeeds with zero removals. The timeline shows how many calls were removed, and the model sees a brief reason in place of each removed call and result. The original tool cards remain intact. Returning to a point before pruning restores the earlier view for the model. Files and services keep their current state.

When the combined size of eligible attachments is too large, the Agent sends the most recent ones and replaces older files with descriptions. This applies to uploads and tool results together. It leaves the surrounding text and saved history intact. The Agent can use `context_recall` on a marked attachment to bring it back as a new result. That result competes for space with other recent files.

If space is still tight or runs low again, the Agent compacts the conversation (**Context compaction**). Each selected checkpoint starts a new pruning cycle. When the full conversation is too large to review, the Agent skips pruning and compacts consecutive segments until the working context fits. Stopping preserves each completed checkpoint.

Choose **Compact context** from the Agent command palette to replace the entire current conversation with a checkpoint, even for a single message. The command skips pruning and leaves no recent messages outside the checkpoint. The service may keep original messages and tool results inside a native checkpoint. Compaction can take several requests. When it succeeds, the conversation opens at the new checkpoint. New input stays queued. The notice reports the command’s outcome, not whether the earlier task is complete.

Compaction sends descriptions of attachments instead of the files themselves, including files returned by tools. This can help when accumulated images prevent a normal request from going through. The checkpoint can preserve observations already discussed but cannot analyze an unseen image. Send the relevant file again if the Agent needs its contents.

The compaction event marks when a checkpoint was created. A freshly loaded conversation shows the latest checkpoint at the start of the retained messages. The reading window stays in place during automatic compaction and when you change models, even if the model uses a different checkpoint. Expand a checkpoint to see its text when available. For opaque native checkpoints, the view identifies the protocol and model. Earlier original messages remain in session history. See [compaction settings](../models-and-agents.md#choose-how-to-compact-long-conversations) for the effects of switching methods or connections.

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

## Reactor: one independent run per input

A Reactor keeps its role, model selection, thinking level and resource links across runs. The role defines what to do. For example, a Router role might check a shared Todo List for an existing assignment and send a message to a Worker. Another role could investigate the same event locally without handing it off.

### What starts a Reactor run?

An Agent message or resource event starts one run. A [Chat](messaging.md) batch is one input even if it contains several messages. Conversations notifications, [Timer and Alarm](schedules.md) reminders, [Todo List](todo-lists.md) notifications and [Project Board](project-boards.md) owner or reviewer events can also trigger runs. Expose the Reactor to the sender to receive events. Give it access in the other direction if it needs to read more or send a reply. Room mentions, Board mentions and Mesh membership are for Agents.

### Why did a follow-up start another run?

A Reactor can make several model requests, use tools and compact its own context during a run. It cannot pause for a direct answer from the user in the workbench. A later message never joins that work, even if it answers a question from the same sender. It starts fresh, without earlier runs' messages, tool results or summaries. Put information needed for follow-up in a shared resource and include a reference the next run can use.

### Why did a later Reactor run finish first?

The concurrency setting limits how many runs can be active at once. Waiting inputs start in arrival order as slots become available. They can finish out of order and act on the same files or tasks. Set concurrency to one when work must happen in sequence. This does not make one run remember another.

### How do I read the Reactor list and check what happened?

The Reactor lists runs rather than offering a composer. Runs are grouped by the day their input arrived, newest first, and keep their place while they work. Each row shows the source, the input or the last visible text block of the final reply, and the tools it used most recently. The extra count is the number of other distinct tools, not the total number of calls. A running row also shows what the run is doing now. A row without a status finished successfully.

Open a run to review its input, progress and recorded actions. The original input remains readable even after the Reactor has compacted its working context.

Several runs can overlap in session history. [Session Manager](session-manager.md) can narrow a search to the records of one run. Looking up that work does not add it to later runs automatically.

### Why did the Reactor finish without replying?

A run's final text stays in Asterism. A reply requires a separate send. For [Chat](messaging.md), making the Reactor available to Chat lets it receive input; making Chat available to the Reactor lets it send a reply. Check the recorded tool result to distinguish a missing send from a failed one.

### Can a stopped or interrupted run resume?

No. You can cancel queued or active work, but cancellation does not undo completed actions. If Asterism shuts down with work still queued or running, the inputs remain in history and unfinished runs appear interrupted. Reopening the session or navigating history does not replay them. Check for earlier effects before sending a new request.
