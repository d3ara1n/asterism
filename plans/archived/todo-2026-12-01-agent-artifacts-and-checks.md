# Agent reports: Artifacts and Checks

Archived 2026-12-03. The maintainer confirmed that both Artifacts and Checks are complete. The original plan below is retained as a historical record.

Filed on 2026-12-01. Status: deferred until there is a concrete producer for each type.

Agent Reports surface confirmed tool outcomes in the turn footer. Both types should come from a tool that owns the meaning of the result, not from assistant prose or inferred patterns in other results.

## Artifacts

Artifacts answer “What can I take away from this turn?” A changed or newly written file is not necessarily a deliverable, and a file returned by a tool may be an input or intermediate result.

Start with an explicit file delivery tool or a tool whose operation already means delivering a result to the user. Have it resolve an explicitly chosen `FileRef`; report only after successful delivery or registration. A file may predate the turn or appear in both Changes and Artifacts. Give the user an open or save action. Decide whether a deliverable is a live reference or captured bytes before promising persistent access; the history entry alone does not preserve the file.

## Checks

Checks answer “What was verified, and what was the result?” Start with a concrete test runner, validator, or CI integration that can identify the check and its scope, distinguish completion from a reported failure or incomplete run, and provide a reference to the original evidence where available.

Do not infer verification from shell command names, stdout patterns, or process exit codes alone. In particular, a zero exit status for a compound command does not establish that a test passed, and an unrun check is not a passing check. Add a report type when an integration can supply these distinctions without guessing.
