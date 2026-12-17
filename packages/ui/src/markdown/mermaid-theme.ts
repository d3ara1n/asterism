import type { MermaidConfig } from "mermaid";
import { useLayoutEffect, useState, type RefObject } from "react";

/** Resolved appearance values; Mermaid computes derived colors and exported files carry no host stylesheet, so every value is concrete. */
export interface DiagramAppearance {
  token(name: string): string;
  fontFamily: string;
  fontSize: string;
  dark: boolean;
}

/**
 * Asterism diagram language on top of Mermaid's base theme: neutral chip-like nodes, shell-toned groups,
 * muted connectors, and the shared radius. `themeCSS` only paints geometry that theme variables do not reach
 * (corner radii and stroke weights); it never changes sizes that Mermaid measures for layout.
 */
export function diagramTheme({ token, fontFamily, fontSize: fontSizeText, dark }: DiagramAppearance): MermaidConfig {
  const card = token("card"), shell = token("card-shell"), foreground = token("foreground"), border = token("border");
  const muted = token("muted"), secondary = token("secondary"), line = token("muted-foreground");
  const selected = token("selected"), primary = token("primary"), primaryText = token("primary-text");
  const fontSize = parseFloat(fontSizeText);
  const radius = parseFloat(token("radius")), control = Math.max(0, radius - 2), small = Math.max(0, radius - 4);
  const palette = Array.from({ length: 8 }, (_, index) => token(`chart-${index + 1}`));
  const corner = (value: number) => `rx: ${value}px; ry: ${value}px;`;
  return {
    theme: "base", look: "classic", fontFamily,
    themeVariables: {
      darkMode: dark,
      background: card, fontFamily, fontSize: fontSizeText,
      radius: radius * 1.5, strokeWidth: 1, useGradient: false, dropShadow: "none",
      primaryColor: secondary, primaryTextColor: foreground, primaryBorderColor: border,
      secondaryColor: selected, secondaryTextColor: token("selected-foreground"), secondaryBorderColor: border,
      tertiaryColor: shell, tertiaryTextColor: foreground, tertiaryBorderColor: border,
      textColor: foreground, titleColor: foreground, lineColor: line, arrowheadColor: line,
      mainBkg: secondary, nodeBkg: secondary, nodeTextColor: foreground, nodeBorder: border,
      clusterBkg: shell, clusterBorder: border, defaultLinkColor: line, edgeLabelBackground: card,
      noteBkgColor: muted, noteTextColor: foreground, noteBorderColor: border,
      actorBkg: secondary, actorBorder: border, actorTextColor: foreground, actorLineColor: border,
      signalColor: line, signalTextColor: foreground,
      labelBoxBkgColor: shell, labelBoxBorderColor: border, labelTextColor: foreground, loopTextColor: foreground,
      activationBkgColor: selected, activationBorderColor: border, sequenceNumberColor: card,
      classText: foreground, rowOdd: card, rowEven: shell,
      stateBkg: secondary, stateLabelColor: foreground, labelBackgroundColor: card,
      transitionColor: line, transitionLabelColor: foreground,
      compositeBackground: shell, compositeTitleBackground: shell, compositeBorder: border, altBackground: shell,
      sectionBkgColor: muted, sectionBkgColor2: card, altSectionBkgColor: card, excludeBkgColor: muted,
      taskBkgColor: secondary, taskBorderColor: border, taskTextColor: foreground,
      taskTextOutsideColor: foreground, taskTextLightColor: foreground, taskTextDarkColor: foreground,
      taskTextClickableColor: primaryText, activeTaskBkgColor: selected, activeTaskBorderColor: primary,
      doneTaskBkgColor: muted, doneTaskBorderColor: border, gridColor: border,
      critBkgColor: token("destructive"), critBorderColor: token("destructive"), todayLineColor: primary,
      personBkg: secondary, personBorder: border,
      // Groups in structural diagrams use neutral surfaces; quantitative charts use the design system's category colors.
      ...Object.fromEntries(Array.from({ length: 12 }, (_, index) => [
        [`cScale${index}`, secondary], [`cScaleLabel${index}`, foreground],
        [`cScalePeer${index}`, border], [`pie${index + 1}`, palette[index % palette.length]],
      ]).flat()),
      pieTitleTextColor: foreground, pieTitleTextSize: fontSizeText,
      pieLegendTextColor: foreground, pieLegendTextSize: fontSizeText,
      pieSectionTextColor: foreground, pieSectionTextSize: fontSizeText,
      pieStrokeColor: card, pieStrokeWidth: "1px", pieOuterStrokeColor: border, pieOuterStrokeWidth: "1px", pieOpacity: "1",
      xyChart: {
        backgroundColor: card, titleColor: foreground, dataLabelColor: foreground, legendTextColor: foreground,
        xAxisTitleColor: foreground, xAxisLabelColor: line, xAxisTickColor: border, xAxisLineColor: border,
        yAxisTitleColor: foreground, yAxisLabelColor: line, yAxisTickColor: border, yAxisLineColor: border,
        plotColorPalette: palette.join(","),
      },
    },
    themeCSS: [
      // Plain rectangles carry no corner attribute; shapes that set their own radius keep it.
      `.node rect.label-container:not([rx]) { ${corner(control)} }`,
      `.cluster > rect, .statediagram-cluster rect { ${corner(radius)} }`,
      `rect.actor { ${corner(control)} }`,
      `rect.note, .edgeLabel rect, .label > g > rect.background { ${corner(small)} }`,
      `.cluster-label text { fill: ${line}; }`,
    ].join("\n"),
    flowchart: { nodeSpacing: fontSize * 2.5, rankSpacing: fontSize * 3, padding: fontSize, diagramPadding: fontSize },
    sequence: {
      actorFontFamily: fontFamily, noteFontFamily: fontFamily, messageFontFamily: fontFamily,
      actorFontSize: fontSize, noteFontSize: fontSize, messageFontSize: fontSize,
      actorMargin: fontSize * 3, messageMargin: fontSize * 2.5, boxMargin: fontSize,
      width: fontSize * 10, height: fontSize * 3.5, diagramMarginX: fontSize, diagramMarginY: fontSize,
    },
    class: { nodeSpacing: fontSize * 2.5, rankSpacing: fontSize * 3, padding: fontSize },
    er: { fontSize, nodeSpacing: fontSize * 2.5, rankSpacing: fontSize * 3, entityPadding: fontSize },
  };
}

function elementAppearance(element: HTMLElement): DiagramAppearance {
  const style = getComputedStyle(element);
  return {
    token: name => style.getPropertyValue(`--${name}`).trim(),
    fontFamily: style.fontFamily, fontSize: style.fontSize, dark: style.colorScheme === "dark",
  };
}

/** The host writes appearance to :root; the diagram theme updates only when resolved values of relevant tokens change. */
export function useMermaidTheme(container: RefObject<HTMLDivElement | null>): MermaidConfig | null {
  const [theme, setTheme] = useState<MermaidConfig | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    let previous = "";
    const update = () => {
      const next = diagramTheme(elementAppearance(element));
      const signature = JSON.stringify(next);
      if (signature === previous) return;
      previous = signature;
      setTheme(next);
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-mode"] });
    update();
    return () => observer.disconnect();
  }, [container]);
  return theme;
}
