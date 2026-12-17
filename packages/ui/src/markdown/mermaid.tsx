import { useI18n, useRendererApplication } from "@asterism-app/sdk/renderer";
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { MermaidConfig } from "mermaid";
import { Copy, FileImage, FileCode, ImageDown, Maximize2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "../ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { IconButton } from "../ui/icon-button";
import { StatusText } from "../ui/status";
import { RevealHeight } from "../reveal-height";
import { commonMessages } from "../messages/common";
import { markdownMessages } from "../messages/markdown";
import { CodeFrame, CopySourceButton } from "./code-frame";
import { diagramDataUrl, diagramPng, standaloneDiagram } from "./mermaid-export";
import { useMermaidTheme } from "./mermaid-theme";
import { MarkdownDocumentContext } from "./presentation";

type RenderedDiagram = { code: string; theme: MermaidConfig } & ({ svg: string; error?: never } | { error: true; svg?: never });

/** Rendered diagrams are cached by theme and source; items remounted during scrolling display directly without rerendering the diagram. */
const renderedDiagrams = new Map<string, RenderedDiagram>();
const renderedDiagramLimit = 64;
const diagramKey = (code: string, theme: MermaidConfig) => `${JSON.stringify(theme)}\n${code}`;
function remember(diagram: RenderedDiagram): RenderedDiagram {
  const key = diagramKey(diagram.code, diagram.theme);
  renderedDiagrams.delete(key);
  renderedDiagrams.set(key, diagram);
  if (renderedDiagrams.size > renderedDiagramLimit) renderedDiagrams.delete(renderedDiagrams.keys().next().value!);
  return diagram;
}

/** Uses Mermaid's official render/strict sanitization; asynchronous results are delivered only to the component instance that still matches. */
export function MermaidBlock({ code, language, streaming, source }: { code: string; language: string; streaming: boolean; source: ReactNode }) {
  const i18n = useI18n();
  const documentMode = useContext(MarkdownDocumentContext);
  const container = useRef<HTMLDivElement>(null);
  const theme = useMermaidTheme(container);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const sequence = useRef(0);
  const [rendered, setRendered] = useState<RenderedDiagram | null>(null);
  useEffect(() => {
    if (streaming || !code.trim() || !theme) return;
    const cached = renderedDiagrams.get(diagramKey(code, theme));
    if (cached?.svg) { setRendered(cached); return; }
    let active = true;
    const renderId = `mermaid-${id}-${++sequence.current}`;
    void (async () => {
      const { default: mermaid } = await import("mermaid");
      if (!active) return;
      mermaid.initialize({
        ...theme,
        startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true,
        htmlLabels: false,
      });
      const { svg } = await mermaid.render(renderId, code);
      const diagram = remember({ code, theme, svg });
      if (active) setRendered(diagram);
    })().catch(error => {
      if (!active) return;
      console.warn("Mermaid diagram could not be rendered.", error);
      setRendered({ code, theme, error: true });
    });
    return () => { active = false; };
  }, [code, streaming, theme, id]);

  // Keep the previous diagram during an appearance change and replace it when the new theme is ready, avoiding a flash back to source code.
  const cached = theme ? renderedDiagrams.get(diagramKey(code, theme)) : undefined;
  const current = cached?.svg ? cached : rendered?.code === code ? rendered : null;
  let content = source;
  if (!streaming && code.trim() && theme) {
    content = current?.svg
      ? <div className="overflow-x-auto bg-card p-3" role="img" aria-label={i18n.text(markdownMessages.markdownDiagram)}
        dangerouslySetInnerHTML={{ __html: current.svg }} />
      : <>
        <div className="p-3">
          {current?.error && current.theme === theme
            ? <Alert variant="destructive"><AlertDescription>{i18n.text(markdownMessages.markdownDiagramFailed)}</AlertDescription></Alert>
            : <StatusText tone="progress">{i18n.text(markdownMessages.markdownDiagramRendering)}</StatusText>}
        </div>
        {source}
      </>;
  }
  const settled = theme && (cached?.svg || (rendered?.code === code && diagramKey(code, rendered.theme) === diagramKey(code, theme)));
  const pending = !streaming && !!code.trim() && !settled;
  const viewKey = !streaming && code.trim() && theme && current?.svg ? "diagram" : current?.error ? "error" : "source";
  const diagram = !streaming && current?.svg ? current : null;
  return <CodeFrame label={language} actions={!documentMode && <>
    {diagram && <DiagramActions svg={diagram.svg} background={String(diagram.theme.themeVariables?.background ?? "")} />}
    <CopySourceButton code={code} />
  </>}>
    <RevealHeight transitionKey={viewKey} animate={!streaming}>
      <div ref={container} data-render-pending={pending ? "" : undefined}>{content}</div>
    </RevealHeight>
  </CodeFrame>;
}

type DiagramAction = "copyImage" | "savePng" | "saveSvg";

/** Copies and files use the diagram as currently rendered, in the active appearance. */
function DiagramActions({ svg, background }: { svg: string; background: string }) {
  const i18n = useI18n();
  const application = useRendererApplication();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = i18n.text(markdownMessages.markdownDiagram);
  const failed = (error: unknown) => {
    console.error("Diagram export failed.", error);
    toast.error(i18n.text(markdownMessages.markdownDiagramExportFailed));
  };
  const expand = () => {
    try { setPreview(diagramDataUrl(standaloneDiagram(svg, background))); } catch (error) { failed(error); }
  };
  const run = async (action: DiagramAction) => {
    setBusy(true);
    try {
      const diagram = standaloneDiagram(svg, background);
      if (action === "saveSvg") {
        if (!await application.files.save("diagram.svg", blobBytes(new Blob([diagram.markup], { type: "image/svg+xml" })))) return;
      } else {
        const png = await diagramPng(diagram);
        if (action === "copyImage") await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        else if (!await application.files.save("diagram.png", blobBytes(png))) return;
      }
      toast.success(i18n.text(action === "copyImage" ? markdownMessages.markdownCopied : commonMessages.saved));
    } catch (error) { failed(error); } finally { setBusy(false); }
  };
  return <>
    <IconButton size="icon-xs" label={i18n.text(commonMessages.expand)} onClick={expand}><Maximize2 /></IconButton>
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <IconButton size="icon-xs" label={i18n.text(markdownMessages.markdownDiagramImage)} disabled={busy}><ImageDown /></IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => { void run("copyImage"); }}><Copy />{i18n.text(markdownMessages.markdownDiagramCopyImage)}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { void run("savePng"); }}><FileImage />{i18n.text(markdownMessages.markdownDiagramSavePng)}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { void run("saveSvg"); }}><FileCode />{i18n.text(markdownMessages.markdownDiagramSaveSvg)}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {preview && <Dialog open onOpenChange={open => { if (!open) setPreview(null); }}>
      <DialogContent size="preview" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
        <img className="mx-auto h-auto max-w-full rounded-md" src={preview} alt={label} />
      </DialogContent>
    </Dialog>}
  </>;
}

async function* blobBytes(blob: Blob) { yield new Uint8Array(await blob.arrayBuffer()); }
