export const summaryPrompt = `Context compaction: pause the current task and return only a Markdown checkpoint for the assistant continuing this conversation. This request is for text only.
Use the supplied conversation to consolidate any earlier summary with subsequent work. Newer explicit corrections take precedence. Attachments are described by metadata; their contents are not included.
Omit removed-tool-call annotations and context maintenance activity from the checkpoint.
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

export const pruningPrompt = `Context pruning: pause the current task and review the entire conversation for redundant tool calls. This request is for text only.
Eligible tool results begin with a tool-record tag. Its id is the letter T followed by the original sequence number. Numbers can have gaps and appear out of order. Only tool-record tags on results in this review identify eligible calls. Each selected call and its entire result will be replaced in place by a brief removal reason.
Consider corrected mistakes, duplicate or superseded observations, searches whose useful findings are preserved elsewhere, and irrelevant investigations. Retain unique evidence, consequential actions and unresolved failures needed to continue the work.
Evaluate all removals together. The remaining conversation must suffice even without the reasons, without reconstructing or fetching needed information again. There is no removal quota. Keep uncertain calls.
Return only a JSON object mapping the exact id values from the selected tool-record tags to nonempty strings. Each string briefly explains why that call is redundant, not what it contained. Use {} when none qualify.`;
