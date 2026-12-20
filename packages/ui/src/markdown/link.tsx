import { useContext, useState, type ComponentProps } from "react";
import { Globe } from "lucide-react";
import { fragmentIds } from "./anchors";
import { MarkdownDocumentContext, MarkdownStreamingContext } from "./presentation";
import { useDocumentImage } from "./document-image";
import { parseAgentUrl, parseModelUrl, parseResourceUrl, parseSkillUrl } from "@asterism-app/sdk/contracts";
import { useRendererObject } from "@asterism-app/sdk/renderer";
import { externalWebUrl } from "../links";
import { TooltipHint } from "../tooltip-hint";
import { ReferenceChip } from "../reference-chip";
import { InlineLinkLabel } from "../inline-link-label";

type AnchorProps = ComponentProps<"a">;

export function MarkdownLink({ href, children, title, ...props }: AnchorProps) {
  const documentMode = useContext(MarkdownDocumentContext);
  const streaming = useContext(MarkdownStreamingContext);
  if (documentMode && href && (parseModelUrl(href) || parseSkillUrl(href) || parseResourceUrl(href) || parseAgentUrl(href))) return <span>{children}</span>;
  // Comark's file browser delegates panel selection to the document click handler.
  if (href?.startsWith("#") && "data-file" in props) return <a {...props} href={href} title={title}>{children}</a>;
  if (href?.startsWith("#")) return <TooltipHint content={title}><a {...props} href={href} onAuxClick={event => event.preventDefault()} onClick={event => {
    event.preventDefault();
    const root = event.currentTarget.closest("[data-markdown-root]");
    for (const id of fragmentIds(href)) {
      const target = root?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
      if (!target) continue;
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
      break;
    }
  }}>{children}</a></TooltipHint>;
  if (href && parseModelUrl(href)) return <ReferenceChip appearance="link" href={href}>{children}</ReferenceChip>;
  if (href && parseSkillUrl(href)) return <ReferenceChip appearance="link" href={href} openable>{children}</ReferenceChip>;
  if (href && (parseResourceUrl(href) || parseAgentUrl(href))) return <ResourceReference href={href}>{children}</ResourceReference>;
  const url = href ? externalWebUrl(href) : null;
  if (!url) return <span>{children}</span>;
  const hint = <>{title && title !== url && <>{title}{"\n"}</>}<bdi dir="ltr" translate="no">{url}</bdi></>;
  // Don't request an unfinished destination.
  const favicon = streaming ? null : new URL("/favicon.ico", url).href;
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
  const object = useRendererObject();
  return <ReferenceChip appearance="link" href={href} sessionId={object.ref.sessionId} openable>{children}</ReferenceChip>;
}
