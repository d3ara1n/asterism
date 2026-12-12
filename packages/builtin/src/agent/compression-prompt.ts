export const summaryPrompt = `Context compaction: pause the current task and return only a Markdown checkpoint for the assistant continuing this conversation. This request is for text only.
Use the full conversation to consolidate any earlier summary with subsequent work. Newer explicit corrections take precedence. Recent messages will also follow the checkpoint verbatim.
The checkpoint preserves the source kind, address, and name of consequential Agent messages and resource events.
The continuing assistant receives current system instructions, agent configuration, instruction files, the skill catalog, and tool definitions from the runtime.
The checkpoint preserves the work's goal, the user's intent, explicit constraints, decisions, unresolved requests, relevant event facts, progress and evidence needed to continue. Completed work, proposals and unverified claims have distinct status. Relevant resource identities, file paths, function names, commands and error messages retain their exact spelling.
Relevant skill names, file paths, and task-specific constraints from skill reads remain in the checkpoint; skill_read provides the current file text when needed.
Use these Markdown sections, keeping each concise:
## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context
## Inputs
## Read & Modified Resources
The Inputs section contains consequential user requests and corrections, Agent communications, and resource events, with their source attribution, exact wording where it affects the task, and repetition consolidated. Read & Modified Resources distinguishes inspected resources from changed resources and preserves relevant identities and paths. Empty sections contain (none).`;
