import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { Monitor, Sun, Moon, FileText, Bot, Palette, RotateCcw, Eye } from "lucide-react";
import { useInView } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getBezierPath, getSmoothStepPath, Position } from "@xyflow/react";

import { accentIds, defaultFontSize, fontSizeRange, grayIds, palettes, streamingAnimations, themeTokens, type AccentId, type Appearance, type GrayId } from "../../../shared/theme";
import { appearanceMessages } from "../../messages/appearance";
import { getI18n, useI18n } from "../../shared/i18n";
import { Markdown, useReducedMotion } from "@asterism-app/ui/markdown";
import { Button } from "@asterism-app/ui/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@asterism-app/ui/ui/dialog";
import { FontPicker } from "@asterism-app/ui/ui/font-picker";
import { NumberInput } from "@asterism-app/ui/ui/number-input";
import { ItemGroup, ItemSeparator, Item, ItemContent, ItemTitle, ItemDescription, ItemActions } from "@asterism-app/ui/ui/item";
import { SwatchGroup, ColorSwatch, TileSwatch } from "@asterism-app/ui/ui/swatch";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { Section } from "@asterism-app/ui/settings-layout";
import { smoothStepRadius } from "../workbench/LinkEdge";
import { ReadStatus } from "../configuration/forms";
import { refreshAppearance, useAppearanceReadState, useAppearanceAction, useAppearance, useScheme } from "./state";

const paletteMessages: Record<string, import("@asterism-app/sdk/contracts").UiMessage> = {
  tundra: appearanceMessages.paletteTundra, graphite: appearanceMessages.paletteGraphite, sky: appearanceMessages.paletteSky, ink: appearanceMessages.paletteInk,
  lagoon: appearanceMessages.paletteLagoon, celadon: appearanceMessages.paletteCeladon, meadow: appearanceMessages.paletteMeadow, honey: appearanceMessages.paletteHoney,
  terracotta: appearanceMessages.paletteTerracotta, coral: appearanceMessages.paletteCoral, rose: appearanceMessages.paletteRose, dusk: appearanceMessages.paletteDusk,
};
const getAccentLabels = (): Record<AccentId, string> => {
  const f = getI18n().formatMessage;
  return {
    blue: f(appearanceMessages.blue), cyan: f(appearanceMessages.cyan), teal: f(appearanceMessages.teal), jade: f(appearanceMessages.jade),
    grass: f(appearanceMessages.grass), amber: f(appearanceMessages.amber), orange: f(appearanceMessages.orange), tomato: f(appearanceMessages.tomato),
    crimson: f(appearanceMessages.crimson), plum: f(appearanceMessages.plum), violet: f(appearanceMessages.violet), indigo: f(appearanceMessages.indigo),
    graphite: f(appearanceMessages.graphite),
  };
};
const getGrayLabels = (): Record<GrayId, string> => {
  const f = getI18n().formatMessage;
  return {
    gray: f(appearanceMessages.neutral), slate: f(appearanceMessages.slate), sage: f(appearanceMessages.sage),
    olive: f(appearanceMessages.olive), sand: f(appearanceMessages.sand), mauve: f(appearanceMessages.mauve),
  };
};
const getFontText = () => ({
  defaultLabel: getI18n().formatMessage(appearanceMessages.systemDefault),
  searchPlaceholder: getI18n().formatMessage(appearanceMessages.searchFonts),
  emptyText: getI18n().formatMessage(appearanceMessages.noMatchingFonts),
  unavailableText: getI18n().formatMessage(appearanceMessages.fontsUnavailable),
});
const radiusCorner: Record<Appearance["radius"], string> = { none: "0px", sm: "3px", md: "5px", lg: "8px" };

/** Terminal font size resets to its default; code font size resets to automatic, where arrow keys start from the default font size. */
function FontSizeField({ kind, value }: { kind: "terminal" | "code"; value: number | null }) {
  const i18n = useI18n();
  const { save, busy } = useAppearanceAction();
  const code = kind === "code";
  return <NumberInput value={value} readOnly={busy} defaultValue={code ? null : defaultFontSize} {...fontSizeRange} unit="px" locale={i18n.locale}
    emptyLabel={code ? i18n.formatMessage(appearanceMessages.auto) : undefined}
    label={i18n.formatMessage(code ? appearanceMessages.codeFontSize : appearanceMessages.terminalFontSize)}
    resetLabel={i18n.formatMessage(code ? appearanceMessages.resetCodeFontSize : appearanceMessages.resetTerminalFontSize)}
    onValueChange={next => {
      if (code) void save({ codeFontSize: next });
      else if (next !== null) void save({ terminalFontSize: next });
    }} />;
}

/** CSS illustrations of the three workbench textures; colors come from --canvas-grid. */
function texture(kind: Appearance["canvas"], gap = 12): CSSProperties {
  const c = "var(--canvas-grid)";
  if (kind === "dots") return { backgroundImage: `radial-gradient(circle, ${c} 1px, transparent 1.2px)`, backgroundSize: `${gap}px ${gap}px` };
  if (kind === "lines") return { backgroundImage: `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`, backgroundSize: `${gap}px ${gap}px` };
  if (kind === "cross") {
    const arm = `linear-gradient(${c}, ${c})`;
    return { backgroundImage: `${arm}, ${arm}`, backgroundSize: "6px 1px, 1px 6px", backgroundRepeat: "no-repeat",
      backgroundPosition: "center", maskImage: undefined, ...crossTile(gap) };
  }
  return {};
}
/** Crosses require tiling: draw with a repeating SVG because gradients cannot repeat a centered cross within each cell. */
function crossTile(gap: number): CSSProperties {
  const h = gap / 2;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${gap}' height='${gap}'><path d='M${h - 3} ${h}H${h + 3}M${h} ${h - 3}V${h + 3}' stroke='black' stroke-width='1'/></svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return { backgroundImage: "none", backgroundColor: "var(--canvas-grid)", maskImage: url, maskSize: `${gap}px ${gap}px`, WebkitMaskImage: url, WebkitMaskSize: `${gap}px ${gap}px` };
}
function Texture({ kind, gap }: { kind: Appearance["canvas"]; gap?: number }) {

  return <span aria-hidden="true" className="absolute inset-0" style={texture(kind, gap)} />;
}

/** Illustrations reuse the workbench's native path algorithms; fixed-aspect endpoints keep the origin ring and open chevron undistorted at any width. */
function ConnectionPreview({ kind, surface = "card", tone = "accent" }: {
  kind: Appearance["edgeStyle"]; surface?: "card" | "canvas"; tone?: "accent" | "resting";
}) {
  const endpoints = { sourceX: 0, sourceY: 12, sourcePosition: Position.Right, targetX: 100, targetY: 44, targetPosition: Position.Left };
  const [path] = kind === "default" ? getBezierPath(endpoints) : getSmoothStepPath({ ...endpoints, borderRadius: kind === "step" ? 0 : smoothStepRadius });
  const color = tone === "resting" ? "color-mix(in oklab, var(--muted-foreground) 58%, var(--canvas))" : "var(--primary)";
  const fill = surface === "canvas" ? "var(--canvas)" : "var(--card)";
  return <div aria-hidden="true" className="relative h-14 w-full" style={{ color }}>
    <svg viewBox="0 0 100 56" preserveAspectRatio="none" className="absolute inset-y-0 left-1 h-14 w-[calc(100%-7px)] overflow-visible">
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
    <svg width={8} height={8} viewBox="-4 -4 8 8" className="absolute left-0 top-[8px] overflow-visible">
      <circle r={2.5} fill={fill} stroke="currentColor" strokeWidth={1.5} />
    </svg>
    <svg width={9} height={10} viewBox="-7.5 -5 9 10" className="absolute right-[1.5px] top-[39px] overflow-visible">
      <path d="M-6 -3.75 L0 0 L-6 3.75" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>;
}

// Simulate arriving chunks, leaving the actual text effects to the shared Markdown renderer.
function StreamingSample({ text }: { text: string }) {
  const [chunk, setChunk] = useState(1);
  const chunks = 36;
  const streaming = chunk < chunks;
  useEffect(() => {
    if (!streaming) return;
    const timer = window.setTimeout(() => setChunk(chunk + 1), 85);
    return () => window.clearTimeout(timer);
  }, [chunk, streaming]);
  return <Markdown streaming={streaming}>{text.slice(0, Math.ceil(text.length * chunk / chunks))}</Markdown>;
}

function MotionSettings({ animation, onChange }: {
  animation: Appearance["streamingAnimation"]; onChange: (value: Appearance["streamingAnimation"]) => void;
}) {
  const i18n = useI18n();
  const sample = i18n.formatMessage(appearanceMessages.streamingSample);
  const label = i18n.formatMessage(appearanceMessages.streamingAnimation);
  const reducedMotion = useReducedMotion();
  const [replay, setReplay] = useState(0);
  const preview = useRef<HTMLDivElement>(null);
  const seen = useInView(preview, { once: true });
  const playing = !reducedMotion && (seen || replay > 0);
  return <Section title={i18n.formatMessage(appearanceMessages.motion)}>
    <ItemGroup className="surface-group">
      <Row label={label} hint={i18n.formatMessage(reducedMotion ? appearanceMessages.reducedMotion : appearanceMessages.streamingAnimationHint)}>
        <ToggleGroup type="single" variant="segmented" size="sm" aria-label={label} value={animation}
          onValueChange={value => value && onChange(value as Appearance["streamingAnimation"])}>
          {streamingAnimations.map(value => <ToggleGroupItem key={value} value={value} className="px-2.5">
            {i18n.formatMessage(value === "none" ? appearanceMessages.animationOff : appearanceMessages[value])}
          </ToggleGroupItem>)}
        </ToggleGroup>
      </Row>
      <div className="surface-inset mx-1 mb-1 min-w-0 px-4 pt-2 pb-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="type-caption flex items-center gap-1.5">
            <Eye aria-hidden="true" className="size-3.5" />{i18n.formatMessage(appearanceMessages.streamingPreview)}
          </span>
          <Button type="button" size="xs" variant="ghost" disabled={reducedMotion} onClick={() => setReplay(value => value + 1)}>
            <RotateCcw />{i18n.formatMessage(appearanceMessages.replay)}
          </Button>
        </div>
        <div ref={preview} className="grid min-h-36 grid-cols-1">
          {/* Reserve the finished layout at the current width and font sizes. Assistive technology reads the complete sample once. */}
          <div className={`col-start-1 row-start-1 ${reducedMotion ? "" : "opacity-0 pointer-events-none select-none"}`}>
            <Markdown>{sample}</Markdown>
          </div>
          {playing && <div aria-hidden="true" className="col-start-1 row-start-1">
            <StreamingSample key={`${animation}-${replay}-${i18n.locale}`} text={sample} />
          </div>}
        </div>
      </div>
    </ItemGroup>
  </Section>;
}

/** Appearance settings save and apply immediately. */
export function AppearanceSettings() {
  const i18n = useI18n();
  const appearance = useAppearance();
  const read = useAppearanceReadState();
  const { save, busy } = useAppearanceAction();
  const scheme = useScheme();
  const [picking, setPicking] = useState(false);
  return <div className="flex flex-col">
    <ReadStatus loaded={read.ready} error={read.error} onRetry={() => void refreshAppearance()} />
    <fieldset disabled={!read.ready || busy} className="flex min-w-0 flex-col border-0 p-0">
    {/* On tall windows the preview stays in view while lower sections are tuned. */}
    <div className="z-10 -mx-1 bg-card px-1 pb-2 [@media(min-height:760px)]:sticky [@media(min-height:760px)]:top-0">
      <LivePreview appearance={appearance} />
    </div>

    <Section title={i18n.formatMessage(appearanceMessages.color)} action={<Button size="sm" variant="outline" onClick={() => setPicking(true)}><Palette />{i18n.formatMessage(appearanceMessages.choosePalette)}</Button>}>
      <ItemGroup className="surface-group">
        <Row label={i18n.formatMessage(appearanceMessages.mode)} hint={i18n.formatMessage(appearanceMessages.modeHint)}>
          <ToggleGroup type="single" variant="segmented" size="sm" aria-label={i18n.formatMessage(appearanceMessages.modeLabel)} value={appearance.mode}
            onValueChange={mode => mode && void save({ mode: mode as Appearance["mode"] })}>
            <ToggleGroupItem value="system" className="px-2.5"><Monitor />{i18n.formatMessage(appearanceMessages.system)}</ToggleGroupItem>
            <ToggleGroupItem value="light" className="px-2.5"><Sun />{i18n.formatMessage(appearanceMessages.light)}</ToggleGroupItem>
            <ToggleGroupItem value="dark" className="px-2.5"><Moon />{i18n.formatMessage(appearanceMessages.dark)}</ToggleGroupItem>
          </ToggleGroup>
        </Row>
        <ItemSeparator />
        <Row label={i18n.formatMessage(appearanceMessages.accentColor)} hint={getAccentLabels()[appearance.accent]}>
          <SwatchGroup aria-label={i18n.formatMessage(appearanceMessages.accentColorLabel)} value={appearance.accent} onValueChange={accent => void save({ accent: accent as AccentId })}>
            {accentIds.map(id => <ColorSwatch key={id} value={id} label={getAccentLabels()[id]} className="border-transparent">
              <span className="absolute inset-0" style={{ background: themeTokens({ ...appearance, accent: id }, scheme).primary }} />
            </ColorSwatch>)}
          </SwatchGroup>
        </Row>
        <ItemSeparator />
        <Row label={i18n.formatMessage(appearanceMessages.gray)} hint={getGrayLabels()[appearance.gray]}>
          <SwatchGroup aria-label={i18n.formatMessage(appearanceMessages.grayLabel)} value={appearance.gray} onValueChange={gray => void save({ gray: gray as GrayId })}>
            {grayIds.map(id => {
              const t = themeTokens({ ...appearance, gray: id }, scheme);
              return <ColorSwatch key={id} value={id} label={getGrayLabels()[id]}>
                <span className="absolute inset-0 flex">
                  <span className="flex-1" style={{ background: t.canvas }} />
                  <span className="flex-1" style={{ background: t.border }} />
                  <span className="flex-1" style={{ background: t["muted-foreground"] }} />
                </span>
              </ColorSwatch>;
            })}
          </SwatchGroup>
        </Row>
      </ItemGroup>
    </Section>

    <Section title={i18n.formatMessage(appearanceMessages.shape)}>
      <ItemGroup className="surface-group">
        <Row label={i18n.formatMessage(appearanceMessages.cornerRadius)}>
          <ToggleGroup type="single" variant="segmented" size="sm" aria-label={i18n.formatMessage(appearanceMessages.cornerRadiusLabel)} value={appearance.radius}
            onValueChange={radius => radius && void save({ radius: radius as Appearance["radius"] })}>
            {([["none", i18n.formatMessage(appearanceMessages.square)], ["sm", i18n.formatMessage(appearanceMessages.small)], ["md", i18n.formatMessage(appearanceMessages.medium)], ["lg", i18n.formatMessage(appearanceMessages.large)]] as const).map(([v, text]) =>
              <Tooltip key={v}><ToggleGroupItem asChild value={v} aria-label={text} className="px-2.5"><TooltipTrigger>
                <span aria-hidden="true" className="size-3.5 border-t-2 border-l-2 border-current [corner-shape:var(--corner-shape)]" style={{ borderTopLeftRadius: radiusCorner[v] }} />
              </TooltipTrigger></ToggleGroupItem><TooltipContent>{text}</TooltipContent></Tooltip>)}
          </ToggleGroup>
        </Row>
        <ItemSeparator />
        <Row label={i18n.formatMessage(appearanceMessages.density)} hint={i18n.formatMessage(appearanceMessages.densityHint)}>
          <ToggleGroup type="single" variant="segmented" size="sm" aria-label={i18n.formatMessage(appearanceMessages.densityLabel)} value={appearance.density}
            onValueChange={density => density && void save({ density: density as Appearance["density"] })}>
            <ToggleGroupItem value="compact" className="px-2.5">{i18n.formatMessage(appearanceMessages.compact)}</ToggleGroupItem>
            <ToggleGroupItem value="standard" className="px-2.5">{i18n.formatMessage(appearanceMessages.standard)}</ToggleGroupItem>
            <ToggleGroupItem value="comfortable" className="px-2.5">{i18n.formatMessage(appearanceMessages.comfortable)}</ToggleGroupItem>
          </ToggleGroup>
        </Row>
      </ItemGroup>
    </Section>

    <MotionSettings animation={appearance.streamingAnimation} onChange={streamingAnimation => void save({ streamingAnimation })} />

    <Section title={i18n.formatMessage(appearanceMessages.fonts)} hint={i18n.formatMessage(appearanceMessages.fontsHint)}>
      <ItemGroup className="surface-group">
        <Row label={i18n.formatMessage(appearanceMessages.interfaceFont)}>
          <FontPicker aria-label={i18n.formatMessage(appearanceMessages.interfaceFontLabel)} value={appearance.uiFont} onValueChange={uiFont => void save({ uiFont })} {...getFontText()} />
        </Row>
        <ItemSeparator />
        <Row label={i18n.formatMessage(appearanceMessages.terminalFont)}>
          <FontSizeField kind="terminal" value={appearance.terminalFontSize} />
          <FontPicker aria-label={i18n.formatMessage(appearanceMessages.terminalFont)} monospaceOnly showAllLabel={i18n.formatMessage(appearanceMessages.showAllFonts)}
            value={appearance.terminalFont} onValueChange={terminalFont => void save({ terminalFont })} {...getFontText()} />
        </Row>
        <ItemSeparator />
        <Row label={i18n.formatMessage(appearanceMessages.codeFont)}>
          <FontSizeField kind="code" value={appearance.codeFontSize} />
          <FontPicker aria-label={i18n.formatMessage(appearanceMessages.codeFontLabel)} monospaceOnly showAllLabel={i18n.formatMessage(appearanceMessages.showAllFonts)}
            value={appearance.codeFont} onValueChange={codeFont => void save({ codeFont })} {...getFontText()} />
        </Row>
      </ItemGroup>
    </Section>

    <Section title={i18n.formatMessage(appearanceMessages.canvas)} hint={i18n.formatMessage(appearanceMessages.canvasHint)}>
      <p className="type-label mb-2">{i18n.formatMessage(appearanceMessages.canvasTexture)}</p>
      <SwatchGroup aria-label={i18n.formatMessage(appearanceMessages.canvasTexture)} value={appearance.canvas} onValueChange={canvas => void save({ canvas: canvas as Appearance["canvas"] })}>
        {([["dots", i18n.formatMessage(appearanceMessages.dots)], ["lines", i18n.formatMessage(appearanceMessages.grid)], ["cross", i18n.formatMessage(appearanceMessages.crosses)], ["none", i18n.formatMessage(appearanceMessages.none)]] as const).map(([v, text]) =>
          <TileSwatch key={v} value={v} label={text}><Texture kind={v} /></TileSwatch>)}
      </SwatchGroup>
      <p className="type-label mb-2 mt-4">{i18n.formatMessage(appearanceMessages.edgeStyle)}</p>
      <SwatchGroup aria-label={i18n.formatMessage(appearanceMessages.edgeStyle)} value={appearance.edgeStyle}
        onValueChange={edgeStyle => void save({ edgeStyle: edgeStyle as Appearance["edgeStyle"] })}>
        {([["default", appearanceMessages.edgeCurved], ["step", appearanceMessages.edgeStep], ["smoothstep", appearanceMessages.edgeSmoothStep]] as const).map(([value, label]) =>
          <TileSwatch key={value} value={value} label={i18n.formatMessage(label)}>
            <ConnectionPreview kind={value} />
          </TileSwatch>)}
      </SwatchGroup>
    </Section>

    </fieldset>
    <PaletteDialog open={picking} onOpenChange={setPicking} appearance={appearance} />
  </div>;
}

/**
 * Live preview: a miniature workbench scene built from the same layers as real object cards, a bordered shell holding its title
 * and a raised sheet holding content, so tone, depth, radius, density, and scheme changes read as they will in the workbench.
 * A link grants the agent access to the note resource, and the agent card shows a ready-to-run state.
 */
function LivePreview({ appearance }: { appearance: Appearance }) {
  const i18n = useI18n();
  return <div aria-hidden="true" className="relative mt-2 overflow-hidden rounded-lg bg-canvas">
    <Texture kind={appearance.canvas} gap={20} />
    <div className="relative flex items-center px-8 py-7">
      <div className="w-48 shrink-0 -translate-y-4 overflow-hidden rounded-xl border bg-card-shell">
        <p className="flex items-center gap-2 px-3 py-2"><FileText className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="type-section min-w-0 truncate">{i18n.formatMessage(appearanceMessages.previewChecklist)}</span></p>
        <div className="surface-inset mx-1 mb-1 space-y-1.5 p-3">
          <span className="block h-1.5 w-full rounded-full bg-muted" />
          <span className="block h-1.5 w-4/5 rounded-full bg-muted" />
          <span className="block h-1.5 w-3/5 rounded-full bg-muted" />
        </div>
      </div>
      {/* Connection: from resource to agent, matching the workbench's resting link tone, hollow origin ring, and open chevron. */}
      <div className="relative flex min-w-16 flex-1 items-center">
        <ConnectionPreview kind={appearance.edgeStyle} surface="canvas" tone="resting" />
        <span className="absolute left-1/2 -translate-x-1/2 -translate-y-8 rounded-sm bg-canvas px-1 text-[10px] text-muted-foreground">{i18n.formatMessage(appearanceMessages.previewRead)}</span>
      </div>
      <div className="w-52 shrink-0 translate-y-4 overflow-hidden rounded-xl border bg-card-shell">
        <div className="flex items-center gap-2 px-3 py-2">
          <Bot className="size-3.5 shrink-0 text-muted-foreground" />
          <p className="type-section min-w-0 flex-1 truncate">{i18n.formatMessage(appearanceMessages.previewReviewer)}</p>
          <span className="surface-tint rounded-full px-1.5 py-0.5 text-[10px]">{i18n.formatMessage(appearanceMessages.previewReady)}</span>
        </div>
        <div className="surface-inset mx-1 mb-1 p-2.5">
          <p className="type-caption">{i18n.formatMessage(appearanceMessages.previewResourceCount)}</p>
          <p className="surface-tint mt-1.5 truncate rounded-sm px-1.5 py-0.5 text-[11px]"><span className="type-code text-muted-foreground">read("checklist.md")</span></p>
          <div className="mt-3 flex justify-end gap-1.5">
            <span className="rounded-md border bg-background px-2.5 py-1 text-xs">{i18n.formatMessage(appearanceMessages.previewEdit)}</span>
            <span className="rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground">{i18n.formatMessage(appearanceMessages.previewRun)}</span>
          </div>
        </div>
      </div>
    </div>
  </div>;
}

/** Palettes are only shortcuts for combinations: no selected state; choosing one writes accent + gray and closes. */
function PaletteDialog({ open, onOpenChange, appearance }: { open: boolean; onOpenChange: (open: boolean) => void; appearance: Appearance }) {
  const i18n = useI18n();
  const scheme = useScheme();
  const { save, busy } = useAppearanceAction();
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{i18n.formatMessage(appearanceMessages.paletteLabel)}</DialogTitle>
        <DialogDescription>{i18n.formatMessage(appearanceMessages.paletteHint)}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {palettes.map(palette => {
          const t = themeTokens({ ...appearance, accent: palette.accent, gray: palette.gray }, scheme);
          const name = i18n.text(paletteMessages[palette.id]!);
          return <Item key={palette.id} asChild variant="outline" className="flex-col items-stretch gap-0 overflow-hidden bg-card p-0 text-left hover:border-ring/60"><button type="button"
            disabled={busy} onClick={() => { void save({ accent: palette.accent, gray: palette.gray }).then(saved => { if (saved) onOpenChange(false); }); }}>
            {/* Miniature UI: a shell on the canvas holding a sheet with text and primary bars, beside a selection fill. */}
            <span aria-hidden="true" className="flex h-16 gap-1.5 p-2" style={{ background: t.canvas }}>
              <span className="flex flex-1 rounded-md border p-0.5" style={{ background: t["card-shell"], borderColor: t.border }}>
                <span className="flex flex-1 flex-col gap-1 rounded-sm p-1.5 shadow-(--shadow-sheet)" style={{ background: t.card }}>
                  <span className="h-1.5 w-3/4 rounded-full" style={{ background: t.foreground }} />
                  <span className="h-1 w-1/2 rounded-full" style={{ background: t["muted-foreground"] }} />
                  <span className="mt-auto h-2 w-8 rounded-sm" style={{ background: t.primary }} />
                </span>
              </span>
              <span className="w-3 rounded-sm" style={{ background: t.selected }} />
            </span>
            <span className="block px-2 py-1.5 text-sm">{name}</span>
          </button></Item>;
        })}
      </div>
    </DialogContent>
  </Dialog>;
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {

  return <Item size="sm"><ItemContent><ItemTitle>{label}</ItemTitle>{hint && <ItemDescription>{hint}</ItemDescription>}</ItemContent><ItemActions>{children}</ItemActions></Item>;
}
