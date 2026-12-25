# Get started

Start with one piece of work, one Agent, and the material needed to make progress. Asterism is a local workbench, but model requests use the provider you configure. Local session storage does not mean that everything the Agent reads stays on your computer.

## Choose a bounded first task

Give the Agent a goal, a scope, and a way to recognize a useful result. “Review these notes for unresolved decisions” is easier to assess than “organize my project.” Say whether you want advice, a proposed change, or changes applied to the underlying material.

Separate routine judgment from decisions you want to keep. For example, you might let an Agent investigate freely while reserving publication, purchases, or commits for your approval. Those instructions express your working agreement; they are not an operating-system permission boundary.

A model connection makes conversation possible. Choose a model suited to the task and check that the connection works before entrusting it with a longer assignment. Provider requests may incur charges, including requests made while checking a connection.

## Give the Agent the right material

Use a session to keep a coherent piece of work together. From Home, you can attach folders and toggle any parameterless resource creation—including both built-in resources and parameterless resources added by enabled external plugins—so the Agent starts with the right workspace. Pairing a Terminal with attached folders starts it in the first folder, and including a Subagent Pool automatically shares attached Directories, Web, and MCP Host resources with both the Agent and the pool. Link only the resources an Agent needs rather than treating the session as a collection of everything you might eventually use. A note can hold an agreed brief; a directory can provide access to working files.

A mention of a path or a reference to an object tells the Agent what you mean. It does not by itself give the Agent access. Likewise, objects visible to you on the workbench are not necessarily available to every Agent there.

Choose between supplying material in a message and linking a resource according to the work. A supplied excerpt can anchor a discussion in what you saw at that moment. A resource is useful when the Agent needs to consult or act on the underlying object as the task develops. If freshness matters, ask it to inspect the current material.

On Home or in the Agent composer, click an attached image, audio file, video or PDF after it finishes uploading to inspect it in a separate island while you write. Removing an attachment leaves an already loaded preview open but excludes the file from the message.

Images added from Home or the composer are visual material, not a backup of the source file. Upload can convert a still image to a smaller WebP before storing it. The preview, history, and later downloads use that stored image. Keep the source separately when exact pixels or metadata matter. Browser and Terminal screenshots are stored as WebP. Viewing an image with a Directory or Chat can also produce an optimized copy without changing the source. If the resulting image is still too large for a single model attachment, the viewing tool reports this rather than returning an image you can only recall later.

Image previews support PNG, JPEG, GIF and WebP up to 32 MiB, 32 million pixels and 16,384 pixels on either side. PDFs up to 64 MiB display one page at a time. You can flip pages, zoom and fit the page to the width. Pages are images, so text selection is unavailable. Password-protected documents cannot be previewed.

Audio and video playback requires an attached copy and a codec supported by your device. Opening an image or PDF supplied as a resource reference reads a temporary copy of the current file. Preview limits do not restrict what you can attach or determine what the selected model accepts.

## Choose when to send a message

In an Agent conversation, press `Enter` to send or `Shift+Enter` to start a new line. An idle Agent starts work immediately. For a running Agent, choose a default in **Settings → Conversation → Send while the agent is running**.

- **Next turn** (default) queues a separate task. Each queued message starts a new turn, in the order shown in the drafts box.
- **This turn** adds a correction or extra context to the next model request. The current response and any tool calls finish first. If the turn ends before the message joins it, the message goes into the next turn.

Once you type a message or attach a file, **Save draft** appears next to the primary action. Click it or press `Ctrl+Enter` to save the message and its attachments as a **Keep** draft, whether the Agent is idle or running. The composer clears so you can write another message. A **Keep** draft stays unsent until you take it out or change its delivery timing. You can also change the timing of a queued message in the drafts box before delivery.

After a reply, the empty message box can show a predicted message in gray. Press `Enter` or click **Send** to send it directly. Press `Tab` or click **Edit** to put it in the message box without sending it. You can then make changes or save it as a draft. Typing or attaching a file hides the prediction. Clearing the box and removing all attachments can bring it back.

Predictions are on by default. The first time the box is empty after a turn finishes, Asterism can make one extra request using the conversation model and context. It uses the lowest configured thinking level available for that model without changing the conversation setting. This request uses tokens even if you ignore the prediction. Turn it off in **Settings → Conversation → Predict my next message**. The prediction stays out of conversation history unless you send it.

In an Agent conversation, messages from other participants and built-in resource notifications use **This turn** so they can reach the Agent while it works. Only your own messages offer **Next turn** in the drafts box.

To revise a message you already sent, choose **Edit message** on it. Asterism first saves any unsent input as a **Keep** draft. If saving fails, the session stays where it is. If the [session rewind](sessions-and-history.md#explore-alternatives-without-assuming-rollback) fails, the saved draft remains available.

Rewinding takes the entire session, including other Agents' conversations, back to just before the message. External files keep their current contents. The original message and attachments return to the composer. You decide when to send. Sending the revision creates a new branch and preserves the original history.

## Review progress against the goal

Treat the Agent's explanation, an operation's reported outcome, and the resulting material as different evidence. A plausible answer is not proof that a file changed; a successful operation is not proof that the change meets your intent. Ask for the evidence appropriate to the task.

Begin with ordinary conversation. When you need another participant, [choose between a continuing Agent, a Reactor and a Subagent Pool](working-with-agents.md) based on what should happen to the next message or assignment.

## Use the application command palette

Press `Command+K` on macOS or `Alt+K` on Windows and Linux to open the application command palette. You can also choose **Commands** in the application menu. The palette works at the application level, so you do not need to focus an Agent first. It shows application commands and any plugin commands that apply where you are.

Type to search, use the arrow keys to highlight a command, and press `Enter` to activate it. On a nested page, use the back button or press `Backspace` with an empty search field to return to the previous page. Press `Esc` to close the palette.

In a session, press `Command+\` on macOS or `Ctrl+\` on Windows and Linux to toggle canvas visibility. When an item in the titlebar island navigation bar has keyboard focus, press `Alt+Left` or `Alt+Right` to reorder it. Clicking an internal resource reference opens its target directly—either in a live detail island (for files, Notes, Board tasks, Todo items, or Subagent Pool tasks) or by focusing and jumping to the referenced message or turn inside its card. Session references navigate to the referenced session. Middle-click or `Alt+Click` a file, island-opening reference, or object open action to open its island in the background without leaving your current view; middle-click an island tab in the titlebar to close it. Most cards and editors also offer **Copy as reference** to capture a clickable link to a specific file line, Note line range, message, or turn.

A plugin can also provide shortcuts that work only when one of its views has focus. Look for a keyboard-shortcuts topic in that plugin’s Manual source if a shortcut works in one view but not in another.

## Review an update before restarting

The installed desktop app checks for updates at startup and downloads an available update from GitHub Releases in the background. The check needs access to `raw.githubusercontent.com`. A new release may take a few minutes to appear. Open the progress ring or update icon beside the application menu to see highlights. Choose **View update** for the full list, download status and **Restart and install**. Closing the reader keeps the download running and leaves your work open. A restart goes through the usual checks for unsaved work and active resources.

In **Settings → About**, choose stable releases only or include prereleases. The choice applies to the next check; an active download continues. You can also check manually from About or the command palette. If an update is available, both open the same reader.

Preview highlights describe changes since the preceding preview. Stable releases have their own theme and cover and describe changes since the preceding stable release. If you follow previews you may recognize some of the stable story. The comparison is for that release, not a personalized list of all the versions you skipped. If the story cannot load, you can still open the GitHub changelog and install the update.

## Leave a useful continuation

Before setting work aside, make the current decision, unresolved questions, and next step clear. Keep durable agreements in material you can revisit rather than relying on the Agent to infer them from a long exchange.

Navigating away from a session is not a stop instruction. Decide explicitly whether work should continue unattended. When returning, distinguish the saved conversation from the current state of files and services, especially if they may have changed elsewhere.

Closing the main window does not quit Asterism on macOS or when the system tray is available on Windows or Linux. The window is released while the background runtime stays active, and desktop notifications (configurable under **Settings → Interface → Desktop notifications**) can alert you when background sessions finish or need attention. On macOS, reopen the window from the Dock. On Windows and Linux, choose **Open Main Window** from the tray menu or launch Asterism again from the desktop launcher. Some Linux desktops do not display tray icons; the launcher still reopens the window if the application is running. To stop the background runtime, explicitly quit Asterism.

## Access from a browser (Web access)

You can open the running desktop workbench from a browser by enabling **Settings → Web access**. Choose the listening scope according to where browsers will connect: **This device only** (`127.0.0.1`) restricts access to the local machine, while **Local network** (`0.0.0.0`) or **Custom address** exposes the workbench to other devices. Set an access password before exposing Web access beyond loopback—without a password, anyone who can reach that address can use the workbench with the desktop instance's capabilities.

When a password is set, signed-in browsers keep a persistent session across reloads. You can sign out from a browser directly, or revoke individual browsers (or all signed-in sessions) from **Settings → Web access** on the desktop app, which immediately disconnects their active tabs.

Web access serves plain HTTP without built-in TLS. Over an untrusted network, reach it through a private VPN or place an HTTPS reverse proxy in front of it, ensuring the proxy preserves `Host` and `X-Forwarded-Proto`.

A connected browser shares the same live sessions, resources, and running work as the desktop window, but host-only capabilities remain on the desktop app: Web access settings, OS desktop notifications, native window controls, and actions that open files in local system applications or the system file manager are unavailable in browser tabs.

For an attachment, script result or Directory file, **Save as** hands the file to the browser's download manager. Keep the workbench tab connected until the transfer finishes. A download request does not confirm that the file reached your device; check the browser for progress or failure. If a download is interrupted, request it again.

To view a report with its local styles, images and scripts, use [HTML preview](resources/files-and-notes.md#preview-a-saved-html-report) instead of downloading just the HTML file.
