# Known issues

## Reused tool call IDs can obscure whether a call ran

When two responses reuse a provider call ID, an earlier submitted call can make a later, unsubmitted call appear to the model as having an unknown outcome. This can happen when generation stops after producing a complete tool input but before tool execution begins. The later call should be reported as cancelled because it never ran.

The workbench Agent checks submission by call ID across the projected history. Changing which records are in view can therefore change the reported outcome. Compaction can expose the discrepancy, but it also occurs in uncompressed conversations. The original execution records remain intact.
