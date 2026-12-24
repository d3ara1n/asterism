# Follow and reply to work from the desktop Dynamic Island

Filed: 2026-12-23

The user confirmed acceptance of the desktop Dynamic Island.

While working in another application, see what is running across sessions, notice a result or a question, and respond without opening the workbench. Keep a specific resource within reach even when it is idle. One always-on-top surface at the top of the screen serves all three needs on macOS and Windows. The desktop Dynamic Island is distinct from the workbench's object islands. It is disabled on Linux.

## What keeps a resource on the island

Show one item per concrete resource, identified by session and resource, not by title, plugin, or session alone. Two Agents in one session can both appear. Repeated activity or notices update the same item. A resource stays while **any** of these conditions holds:

- **Working:** it has active work. An open instance alone does not count.
- **Notified:** it has an unread notice. Consuming a reminder does not finish work or answer a question.
- **Pinned:** the user wants to return to this resource when idle, without opening the workbench.
- **Being viewed:** it is the currently expanded resource. Reading its notice must not remove the content being read.

Pinning changes membership only. It neither locks selection nor keeps the island expanded. New notices still appear and the user can switch resources in either direction. Unpinning removes only the pin. Renaming a resource must not break its identity; never redirect an unavailable target to another resource.

The user clicks to expand and clicks to collapse. Switching applications, losing focus, or receiving another notice must not dismiss an expanded view, replace its selection, or disturb text being entered. A user can read a completed reply, copy text from a browser, return, and send it. On collapse or switching away, drop the previous viewing condition and re-evaluate membership. With no items, the island disappears.

## Keep other applications usable

A pinned item can outlast the work and cover browser tabs or a toolbar indefinitely. Let the user move the island along the top edge and keep that relative position across restarts and display changes. Keep wider views on screen without losing the chosen anchor. Dragging up stows Compact View as a movable status strip. It follows activity without opening content or reading reminders. Keep it stowed through new work, notifications and empty periods until the user clicks it to restore Compact View or the island page closes.

The main window and island can coexist. Opening the workbench targets the exact resource. Neither closing the workbench nor collapsing the island stops accepted work. There is no separate Quick Window, detachable card, or transfer of the full workbench view.

## What plugins contribute

The host owns the resource list, selection, window, navigation, and default presentation. An optional **Dynamic Island Entry** supplies a Compact View, an Expanded View, or both. Registration affects presentation, never eligibility. Without a compact view, show generic identity and status. Without an Expanded View, provide a direct route to the resource in the main window, not an empty plugin view.

Use a shared macOS-style visual language on both platforms, distinct from the workbench. Give plugins reusable SDK components for the activity indicator, moving text, transitions, messages and controls. The host does not interpret Agent output or request model summaries.

## First consumer: the builtin Agent

- **Compact:** an orbit indicates activity beside one line of content. Show a thinking label without reasoning text, a short tool activity, a request for attention, or the streaming text moving left as it grows. Change activities with an upward, blurred flip. On completion, replace the scrolling tail from right to left with a short Utility summary when available. Show completion or failure immediately, independently of summary generation.
- **Expanded:** show one recent interaction. Keep the original input, folding long text with scrolling available. Stream the latest visible text block into the reply bubble. A new text block pushes the previous one out. Thinking, tool calls and termination change the status at the lower left, not the bubble. Preserve the last text even if execution ends at a tool. Do not wait for a final-reply classification, substitute a summary, or show an expandable execution log.
- **Act:** reply to the same Agent without overwriting a workbench draft. When a tool needs a decision, offer its compact interaction in the action area, preserving the reply draft. Both windows address the same pending question. Unsupported interactions lead to the main window. Handling one question must not submit a chat message.

## Related plans

- [x] [Desktop Dynamic Island delivery and handoff](todo-2026-12-23-dynamic-island.md)
- [x] [Quick window for pinned resource views](todo-2026-11-30-quick-window.md) — superseded. Resource pins retain quick access; the mutually exclusive window and full conversation tabs are not planned.
