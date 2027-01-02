import { useContext, useState, type ComponentProps } from "react";
import { Globe } from "lucide-react";
import { fragmentIds } from "./anchors";
import { MarkdownDocumentContext, MarkdownStandaloneContext, MarkdownStreamingContext } from "./presentation";
import { useDocumentImage } from "./document-image";
import { referenceKind } from "../references";
import { useRendererResource } from "@asterism-app/sdk/renderer";
import { externalWebUrl } from "../links";
import { TooltipHint } from "../tooltip-hint";
import { ReferenceChip } from "../reference-chip";
import { InlineLinkLabel } from "../inline-link-label";

type AnchorProps = ComponentProps<"a">;

/** Reveal outer containers first, delegating selection to their own controls. */
function revealFragment(target: HTMLElement, root: Element) {
  const containers: HTMLElement[] = [];
  for (let item: HTMLElement | null = target; item && item !== root; item = item.parentElement) {
    if (item.matches("details, [role=tabpanel], [data-panel]")) containers.push(item);
  }
  for (const item of containers.reverse()) {
    if (item instanceof HTMLDetailsElement) item.open = true;
    if (item.hasAttribute("data-panel")) item.dispatchEvent(new CustomEvent("comark:reveal", { bubbles: true }));
    const tab = item.getAttribute("aria-labelledby");
    if (tab && item.getAttribute("role") === "tabpanel") {
      const button = root.querySelector<HTMLElement>(`[role=tab]#${CSS.escape(tab)}`);
      if (button?.getAttribute("aria-selected") === "false") button.click();
    }
  }
}

export function MarkdownLink(props: AnchorProps) {
  const { href, children } = props;
  const documentMode = useContext(MarkdownDocumentContext);
  const standalone = useContext(MarkdownStandaloneContext);
  const kind = href && referenceKind(href);
  if ((documentMode || standalone) && kind) return <span>{children}</span>;
  // Comark's file browser delegates panel selection to the document click handler.
  if (href?.startsWith("#") && "data-file" in props) return <a {...props} />;
  if (href && (kind === "resource" || kind === "agent")) return <ResourceReference href={href}>{children}</ResourceReference>;
  if (href && kind) return <ReferenceChip appearance="link" href={href} openable={kind !== "model"}>{children}</ReferenceChip>;
  return <StandardLink {...props} />;
}

export function StandardLink({ href, children, title, ...props }: AnchorProps) {
  const streaming = useContext(MarkdownStreamingContext);
  const standalone = useContext(MarkdownStandaloneContext);
  if (href?.startsWith("#")) return <TooltipHint content={title}><a {...props} href={href} onAuxClick={event => event.preventDefault()} onClick={event => {
    event.preventDefault();
    const root = event.currentTarget.closest("[data-markdown-root]");
    for (const id of fragmentIds(href)) {
      const target = root?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
      if (!target) continue;
      revealFragment(target, root!);
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
      break;
    }
  }}>{children}</a></TooltipHint>;
  const url = href ? externalWebUrl(href) : null;
  if (!url) return <span>{children}</span>;
  const hint = <>{title && title !== url && <>{title}{"\n"}</>}<bdi dir="ltr" translate="no">{url}</bdi></>;
  // Don't request an unfinished destination.
  const favicon = streaming || standalone ? null : new URL("/favicon.ico", url).href;
  return <TooltipHint content={hint}><a {...props} href={url} target="_blank" rel="noopener noreferrer">
    <WebLinkLabel favicon={favicon}>{children}</WebLinkLabel>
  </a></TooltipHint>;
}

function WebLinkLabel({ favicon, children }: { favicon: string | null; children: AnchorProps["children"] }) {
  const embedded = useDocumentImage(favicon);
  const [failedFavicon, setFailedFavicon] = useState<string | null>(null);
  const globe = <Globe className="size-full text-muted-foreground" data-render-pending={embedded?.status === "pending" ? "" : undefined} />;
  const icon = embedded
    ? embedded.status === "ready" ? <img src={embedded.src} alt="" width={14} height={14} className="size-full" /> : globe
    : favicon && favicon !== failedFavicon
    ? <img key={favicon} src={favicon} alt="" width={14} height={14} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        className="size-full" onError={() => setFailedFavicon(favicon)} />
    : globe;
  return <InlineLinkLabel icon={icon}>{children}</InlineLinkLabel>;
}

/** Resource IDs are scoped to the session of the object rendering the message. */
function ResourceReference({ href, children }: { href: string; children: AnchorProps["children"] }) {
  const object = useRendererResource();
  return <ReferenceChip appearance="link" href={href} sessionId={object.ref.sessionId} openable>{children}</ReferenceChip>;
}
