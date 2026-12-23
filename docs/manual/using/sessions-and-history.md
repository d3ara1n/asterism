# Organize sessions and use history

A session brings together the history and workspace for a piece of work. The canvas shows its resources and their links. History shows how the work unfolded, including alternative branches. The active timeline follows one path through those branches to the point where work continues.

## Choose a useful context boundary

Keep work together when it shares a goal, decisions, and material. Start a separate session when the assumptions or responsibilities need a clean boundary. Several Agents can share a session without sharing the same conversation or resource access.

Folders help you find related sessions and reusable setups. They are organizational labels, not shared context or links. Choose names that explain why you would return to the work rather than trying to encode every resource it uses.

Separate sessions do not isolate external effects. Two contexts can still refer to the same files or service. If their work overlaps, agree on ownership and handoffs rather than assuming that separate conversations prevent interference.

## Refer to another session

Choose **Copy as reference** from a session's sidebar menu, or type `@` in the composer and choose **Sessions**. The link points to the whole session in this workspace. Its label can describe a decision or topic instead of repeating the title. Renaming or moving the session leaves the link and its original label intact.

Hover to see the current title, status, and folder without waking the session. Opening the link works like selecting the session in the sidebar. An archived session must be restored before you can open it.

Sending the link does not add the other session's history to the conversation. An Agent with a linked [Session Manager](resources/session-manager.md) can look up the session and read its history.

## Distinguish history, context, and current reality

Each Agent has its own **conversation** on the active timeline. If two Agents share a session, a message you send to one does not automatically appear in the other's conversation.

The **model context** is what the model receives for a particular request. It includes material from that conversation, current instructions, and available tools. Switching models keeps the conversation intact, even when the new model receives a different representation of earlier messages or attachments.

Long conversations can use summaries of earlier material. Compaction helps make a continuing conversation manageable; it does not replace the recorded history or undo changes. Keep important agreements explicit and revisit original evidence when a summary is not enough for the decision at hand.

When resuming older work, ask what may have changed since the last observation. A recorded result tells you what a file, shared list, or service contained at the time. Check the resource again if its current state matters.

## Explore alternatives without assuming rollback

Browsing an earlier point lets you inspect it without changing the current work. Explicitly continuing from that point and adding work creates another continuation while preserving the previous one. If a filter or search hides your selection, clear the filter or select a visible entry before continuing.

Use branching to explore a different approach or return to an earlier decision. It changes the history path used for continuing work and reconstructs the session arrangement recorded there. Timeline-backed resources such as Notes, Rooms, and Project Boards reconstruct their contents along the selected branch, while external files, shared Todo lists, and external services retain their current values.

Before continuing an old approach, reconcile its assumptions with the present material. If comparing alternatives requires isolated files or reversible external actions, arrange that explicitly; a history branch alone does not provide it.

## Reuse an arrangement, not a running past

Templates are useful for recurring combinations of participants, resources, and links. Save the parts of a setup that express how you want to begin similar work, then supply the new task's goal and material separately.

To start new sessions at a particular object island, focus that island before saving and include its object in the template. If the template has no saved focus, the new session starts at the canvas. File editors and other resource locations are not part of a template's starting layout.

Replacing an existing template updates the starting arrangement for future sessions, not sessions already created from it. The replacement is a complete snapshot rather than a merge: objects omitted from the new selection are no longer part of that template. Its name and folder stay the same, and changes in a source session do not update it automatically.

Home can list templates by recent use. A template's use time is recorded each time a session starts from it. Templates that have not been started since this record was introduced have no use time and appear after used ones.

A template starts a new session rather than copying an ongoing conversation or suspending and resuming its processes. Each resource determines which setup data it can reuse. References to external locations still point into the external world, so review them before treating a new session as an independent copy.

## Read activity and reminders separately

A running indicator means a resource still has live work. An attention, success, or error notice points to something that happened. A session can show both: work may continue after a result or request for attention, and starting more work does not erase an earlier notice. Different kinds of notice from the same resource can remain together, so a summary indicator is not the complete account of its work.

Hover over the session row or focus it with the keyboard to preview the details without clearing reminders. Clicking the icon or title opens the session and clears its reminders, but leaves work and unresolved interactions intact. For example, reading a session with a question does not answer or cancel that question; handle it in the conversation. A cleared reminder is therefore not evidence that all obligations have been resolved. On macOS and Windows, leaving the workbench in the background or minimized keeps new reminders unread until you return to the session or read the resource on the Dynamic Island.

After reconnecting, you can see work that is still running. On macOS and Windows the desktop application keeps unread reminders even when the workbench window is closed. In other clients reminders belong to the page, and missed events are not replayed. Restarting the application does not restore reminders from history.

In the desktop application, **Settings → Interface → Desktop notifications** controls operating-system notifications when the main window is hidden or unfocused—including when closed to the Dock or system tray while the background runtime stays active. Choose **All** (the default), **Needs attention & errors**, or **Off** (this setting is hidden in Web Access browser clients). Newer notifications replace earlier ones for the same resource, focusing the session dismisses its active notifications, and clicking a desktop notification brings you straight to that session without disturbing its open island layout. Like in-app reminders, clicking or dismissing an OS notification does not answer a pending question or stop running work.

To browse, search, or manage sessions across the workspace from within an Agent conversation—including inspecting sleeping or archived history without waking those sessions—see [Session Manager](resources/session-manager.md).

## Follow resources from the Dynamic Island

On macOS and Windows, turn on **Dynamic Island** in the **Interface** section of General settings. It appears at the top of the primary display, above other applications, even with the workbench closed while Asterism is running. This setting is independent of operating-system notifications. It is not available on Linux or in Web Access.

The Compact View shows one resource at a time. Use the arrows to move between resources, including different Agents in the same session. An open but idle terminal is not work in progress. Use **Pin to Dynamic Island** in a resource menu or the Objects panel to keep an idle resource available across restarts. Pinning does not lock the selection or keep the island expanded. If a pinned resource leaves the current history path, the pin remains unavailable until the resource returns or you unpin it. Neither view wakes a sleeping session or keeps an active session awake. For a sleeping session, use **Open in workbench** to resume access to its resources.

If the island covers a tab or toolbar, drag the compact item sideways along the top edge. Asterism remembers its relative position across restarts and display changes. Near an edge, a wider view moves inward just enough to fit.

Drag the compact item upward to stow it as a small status strip. The strip follows the selected resource: gray for idle, blue for work, amber for attention, green for completion and red for an error or an unavailable resource. You can drag the strip sideways too. Click it to return to Compact View without reading any reminders. New activity never unstows the island, even after it was empty. Restarting Asterism or turning the feature off and back on resets it to Compact View.

Click the compact item to expand it. This reads that resource's reminders, not the rest of the session's. You can switch applications to copy text without losing the expanded item. New reminders can change the compact selection, but never replace an expanded resource. Click the heading or press Escape to collapse. Once you leave a resource it drops out if it has no work, unread reminders or pin. The island hides when empty. Use **Open in workbench** for the full resource, including when a plugin offers no quick actions.

A tool label shows the current or most recent operation while the Agent works. It can remain visible after a fast call finishes. The island groups rapid changes rather than replaying every call; use the workbench for the execution history.

For a builtin Agent, the Expanded View shows one turn: the original input and the latest text the Agent has written. This can be a progress update rather than a final answer. Scroll up through the reply to see your input. Scrolling away from the bottom pauses automatic following; use the down arrow to return to the latest text. Tables and code can scroll sideways. Open the workbench for interactive widgets, resource references or earlier turns.

Reply here without replacing a draft in the workbench. While the Agent is running, the send control indicates whether your message joins the current turn or queues a follow-up according to your Conversation settings.

When tools need your input, their requests take the place of the reply box, one at a time. The number on the stack counts other requests, not questions in the current group. Answer or cancel in either window; reading a request does neither. Your quick reply draft returns when the stack clears.

For a question group, type on the underlined row to supply your own choice. Use **Note** to add instructions for the whole group. You can go back to change earlier answers. **Submit answers** on the last question sends the group without a separate review page. Unsubmitted answers stay in the window where you entered them.

Compact View shows the first question of the front request while the Agent waits, or a checkmark beside the end of a completed reply. A short summary can replace the line from right to left. If no summary arrives, the original question, reply tail or status stays visible. Expanded View always shows the original content.

With the island enabled and a Utility model configured, the builtin plugin requests summaries for tool attention, completion, failure and limit notices, including for Agents you are not viewing. This uses additional tokens. Depending on the notice, the model can receive question text, visible Agent progress or final reply text, tool identifiers and outcome categories, and a failure code. It does not receive raw tool payloads or diagnostic traces as separate inputs. Ordinary tool activity alone does not trigger a request. There is no separate summary switch, and these summaries do not change operating-system notifications.

## Decide what should remain active

A session has one of three lifecycle states: **active** (its live resources can continue running in the background even when viewing another session), **sleeping** (saved work is retained while live resource instances are ended), or **archived** (moved to the recycle bin with live resources ended). An **active session** indicates session liveness and is distinct from whether a resource or Agent inside it is currently **busy** running work.

Switching sessions does not stop their work. Use an explicit stop when the intent is to stop execution, and distinguish that from merely putting a conversation out of sight.

Sleep keeps saved work while ending its running resource lifetimes. Archiving sets a session aside and also ends its running resources. Restoring saved objects is not the same as resuming an external process from its previous instruction. If ongoing coordination depends on live participants, plan for their availability rather than relying on a session's presence in history.

To clear old sessions from the sidebar without reviewing them one by one, choose how long a session can stay asleep before it moves to the recycle bin. The interval starts when the session falls asleep, so enabling automatic archival can move sessions that are already overdue. Opening a sleeping session ends that interval; if it sleeps again, it starts a new one. Time spent with Asterism closed counts, and overdue sessions move to the bin on the next startup.

Time in the recycle bin starts at actual archival, regardless of how long the session slept. To tidy the sidebar but keep the history available to restore, leave automatic archival enabled and set deletion after archival to Never.

Treat permanent deletion as a separate decision from ending active work. Saved history may be valuable even when the original arrangement is no longer useful; neither keeping nor deleting that history undoes external effects.
