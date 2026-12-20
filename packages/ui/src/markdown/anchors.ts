import type { NodeTransform } from "comark";

/** Scope IDs at render time: the incremental parser reuses previously parsed nodes. */
export function scopedAnchors(prefix: string, backLabel: string): NodeTransform {
  return ({ tag, props, parent }) => {
    const { id, href } = props;
    const fragment = typeof href === "string" && href.startsWith("#");
    if (typeof id !== "string" && !fragment) return;
    const scoped = { ...props };
    if (typeof id === "string") scoped.id = prefix + id;
    if (fragment) scoped.href = "#" + prefix + href.slice(1);
    if (tag === "h2" && parent?.[1].class === "footnotes") return { tag: "FootnoteLabel", props: scoped };
    if (tag === "a" && parent?.[1].class === "footnote-ref") scoped["aria-describedby"] = prefix + "footnotes";
    if (props.class === "footnote-backref") scoped["aria-label"] = backLabel;
    return { props: scoped };
  };
}
