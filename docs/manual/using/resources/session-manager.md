# Browse and manage workspace sessions with Session Manager

A Session Manager resource gives an Agent a workspace-wide view of sessions and folders, read-only history browsing and search across sessions, and controlled session state updates. Unlike a link to one specific Agent, it operates at the workspace catalog level while remaining an explicit opt-in resource on the session.

## Cold reads never wake sleeping or archived sessions

Listing sessions, inspecting session details, browsing historical records, or running text/regex searches across `active`, `sleeping`, or `archived` sessions reads persisted storage directly. Reading a sleeping or archived session never wakes it, updates its last-opened time, or starts its live runtime resources.

By default, history browsing and search focus on primary timeline content (`primary` and `detail` levels for browsing; `primary` on the active timeline for search) so tool traces, thinking records, and abandoned branches do not drown out main decisions. Broaden the scope or preview levels when investigating earlier branches, tool outputs, or structural workbench events.

Several runs from one Reactor can overlap. Filtering by source finds that Reactor's records; using a run's record group in history or search narrows the evidence to that run. The branch and preview level filters still apply. Reading the records does not restart the work.

## State updates preserve history and protect the current session

Session Manager can update explicit catalog state—marking another non-archived session `completed`, toggling `keepAwake`, moving it to a folder, archiving it to the recycle bin, or restoring an archived session—without appending to or altering that session's recorded history.

To prevent self-disruption, an Agent cannot modify, archive, or restore the session that owns its Session Manager (read, inspect, and search still work on the current session). Archiving an `active` session with busy work or live-resource disposal warnings is skipped and reports those warnings unless forced explicitly. Renaming sessions and manual sleep or wake remain outside Session Manager's operations.
