---
name: rich-replies
description: Read this skill before composing a reply when a visual comparison, chart, progress summary, walkthrough, file tree, or expandable report would help the user understand or decide. Use it proactively even if the user never asks for formatting. Asterism renders cards, tabs, charts, and other native blocks directly in chat. Use plain Markdown for simple answers and widget for custom interactions or UI mockups.
---

# Rich replies

Choose the form that helps the reader answer their question. Lead with the answer, then show the comparison, evidence, or procedure. Often one block is enough. Keep essential conclusions and warnings visible outside tabs and folded sections.

Write Comark UI syntax **directly in the reply**, in the user's language. The examples below are fenced to show the syntax; omit the outer Markdown fence when using them. Keep ordinary Markdown for prose, lists, links, code, and exact-value tables. Use these blocks in chat, not in portable Markdown files unless the destination supports them.

## Choose by what the reader needs

| Reader's task | Use |
| --- | --- |
| Weigh a few options side by side | Cards. For many options compared on the same criteria, use a table. |
| Follow just one variant, such as their platform | Tabs. Use `widget` if changing a control should recalculate the result. |
| Spot a trend or assess a change | A chart or before/after metrics. See [Data](references/data.md) for chart choices, deltas, tiles, and progress. |
| Follow a procedure with several parts | Steps. Use a short numbered list for simple instructions. |
| Inspect the evidence behind a conclusion | Details for a log or calculation. See [Technical replies](references/technical.md) for file trees, related files, fields, and cited sources. |

## Patterns

Start a block with `::name`, put attributes in braces, and close with `::` alone. Add one colon per nesting level on **both** the opener and closer. Keep a space before an inline component, including after CJK text.

### Compare alternatives

```md
::card-group
:::card{title="Keep a local copy"}
Works offline. Changes on another device need a manual sync.
:::
:::card{title="Stream on demand"}
Saves disk space. Opening a file requires a connection.
:::
::
```

For unframed columns, use `::columns{cols="2"}` with one `:::column` per side. A single card can stand alone as `::card{title="…"}`.

### Offer separate paths

```md
::tabs
:::tabs-item{label="Keyboard"}
Press **Ctrl + P** and enter the file name.
:::
:::tabs-item{label="Mouse"}
Open **File → Quick Open** and select a file.
:::
::
```

Give each tab a distinct label. Put shared instructions before or after the tabs. Use `::tabs` for rendered diagrams, formulas or interactive widgets. Reserve `::code-group` for comparing ordinary code samples; it can omit blocks transformed into diagrams or formulas.

### Walk through a check

```md
::steps
### Record a baseline
Open the same document twice and record both load times.

### Repeat after the change
Compare first opens separately from repeat opens.
::

::details{summary="Why separate the two?"}
The second open can reuse cached data. Combining the times hides that difference.
::
```

### Flag a status or consequence

```md
Import :badge[Partial]{color="warning"}

> [!WARNING]
> Two rows are missing dates. The totals below exclude those rows.
```

Use a meaningful label, not color alone. Replace example data and claims with facts from the task. Preserve Asterism reference links inside blocks. Use inline content rather than local file paths, remote embeds, or icon downloads.
