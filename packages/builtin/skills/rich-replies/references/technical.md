# Technical replies

## Locate a change

For one file, link directly to it. Use a tree when the relationship between paths matters. Inside `::file-tree`, use one plain fence, two spaces per level, and a trailing slash for folders. Mark added, modified, and removed entries with `+`, `~`, and `-`. Put clickable Asterism references in the surrounding prose.

````md
::file-tree
```
src/
  + storage/
    + index.ts
  ~ app.ts
  - legacy-store.ts
```
::
````

## Show how files fit together

Use `::files` for a small self-contained example. Supply each file's contents in a fence and its relative path in brackets. The paths are labels, not instructions to open files. For actual project files, prefer links and explain only the relevant changes.

````md
::files{title="Temperature conversion" selected="main.ts"}
```ts [main.ts]
import { celsius } from "./units";
console.log(celsius(68));
```

```ts [units.ts]
export const celsius = (f: number) => (f - 32) * 5 / 9;
```
::
````

## Explain a small interface

Name the field, give its type, then describe what the value changes. Include defaults only when known.

```md
::field-group
:::field{name="destination" type="string" required}
Directory that receives the exported files.
:::
:::field{name="overwrite" type="boolean" default="false"}
Allow existing files with matching names to be replaced.
:::
::
```

## Connect claims to web sources

Use direct links for a single source. When several claims share evidence, place `:cite[n]` next to the claim and use one numbered `::sources` list for the reply. Numbers start at 1 and follow list order. Cite only sources you actually consulted.

```md
An ETag identifies a representation :cite[1]. A matching conditional request can return 304 without a new response body :cite[2].

::sources
1. [MDN: ETag](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag)
2. [MDN: 304 Not Modified](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/304)
::
```
