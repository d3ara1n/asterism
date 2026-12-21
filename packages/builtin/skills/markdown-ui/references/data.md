# Data in a reply

Use observed values or label a hypothetical example explicitly. State the unit, period, and comparison baseline. Keep missing observations distinct from zero. If the reader needs exact values more than a pattern, use a Markdown table.

## Chart a pattern

Start with the finding, for example: “The backlog doubled on Tuesday and returned to Monday's level by Wednesday.”

```md
::chart{type="line" title="Open requests at close of business"}
| Day | Requests |
| --- | ---: |
| Mon | 12 |
| Tue | 24 |
| Wed | 12 |
::
```

The first column labels the observations. Each subsequent column is a numeric series. Put units in the title or headers, use plain numbers in the cells, and keep series on a comparable scale. The chart already includes its data table.

| Question | `type` | Data shape |
| --- | --- | --- |
| Which category is largest? | `bar` | One row per category; add `horizontal` for long labels |
| How did it change over time? | `line` | One row per period, in order |
| What contributes to each total? | `stacked` | One column per additive part, not a separate total column |
| Do two measurements move together? | `scatter` | Paired numeric observations, x first |
| What fraction belongs to each group? | `pie` | A few mutually exclusive parts of one whole, all nonnegative |

## Compare measurements

For a single change, place the delta in a sentence. For a known count, show the numerator and denominator.

```md
Median wait fell :delta{from=80 to=60 unit="ms" better="lower"} after batching.

Migration :progress{value=18 max=24 label="Projects moved"}
```

For several comparable changes, supply exactly three columns. The renderer computes the change column. Set `better="lower"` or `better="higher"` only if that direction is meaningful for every row. For rates, distinguish percentage points from relative change in prose.

```md
::stats{better="lower"}
| Wait time | Baseline | Batched |
| --- | ---: | ---: |
| Median | 80 ms | 60 ms |
| 95th percentile | 240 ms | 180 ms |
::
```

For a snapshot without a baseline, use two columns and `tiles`.

```md
::stats{tiles}
| Review queue | Count |
| --- | ---: |
| Awaiting review | 7 |
| In review | 3 |
| Approved | 14 |
::
```
