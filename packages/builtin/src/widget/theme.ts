export const WIDGET_INLINE_MIN_HEIGHT = 48;
export const WIDGET_INLINE_MAX_HEIGHT = 520;
export const WIDGET_TAILWIND_RUNTIME_KEY = "asterism-builtin-tailwind-4.3.5";

/** Semantic Asterism design-system tokens mirrored into isolated widget frames. */
export const WIDGET_THEME_TOKENS = [
  "--background",
  "--foreground",
  "--card",
  "--card-shell",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--primary-text",
  "--secondary",
  "--secondary-foreground",
  "--selected",
  "--selected-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--destructive",
  "--destructive-foreground",
  "--destructive-surface",
  "--success",
  "--success-foreground",
  "--warning",
  "--warning-foreground",
  "--border",
  "--input",
  "--ring",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--chart-6",
  "--chart-7",
  "--chart-8",
  "--chart-9",
  "--radius",
  "--radius-sm",
  "--radius-md",
  "--radius-lg",
  "--radius-xl",
  "--radius-inset",
  "--shadow-sheet",
  "--shadow-lift",
  "--font-sans",
  "--font-mono",
] as const;

export interface WidgetThemeSnapshot {
  readonly mode: "light" | "dark";
  readonly vars: Readonly<Record<string, string>>;
}

export function readWidgetTheme(root: HTMLElement = document.documentElement): WidgetThemeSnapshot {
  const computed = getComputedStyle(root);
  const mode = root.dataset.mode === "dark" ? "dark" : "light";
  const vars: Record<string, string> = {};
  for (const token of WIDGET_THEME_TOKENS) {
    const value = computed.getPropertyValue(token).trim();
    if (value) vars[token] = value;
  }
  return { mode, vars };
}

export interface WidgetRuntimeStyle {
  readonly type?: string;
  readonly css: string;
}

const tailwindThemeCss = `
@custom-variant dark (&:where([data-mode=dark], [data-mode=dark] *));
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-shell: var(--card-shell);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-selected: var(--selected);
  --color-selected-foreground: var(--selected-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-success: var(--success);
  --color-success-foreground: var(--success-foreground);
  --color-warning: var(--warning);
  --color-warning-foreground: var(--warning-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-chart-6: var(--chart-6);
  --color-chart-7: var(--chart-7);
  --color-chart-8: var(--chart-8);
  --color-chart-9: var(--chart-9);
  --font-sans: var(--font-sans);
  --font-mono: var(--font-mono);
  --radius-sm: var(--radius-sm);
  --radius-md: var(--radius-md);
  --radius-lg: var(--radius-lg);
  --radius-xl: var(--radius-xl);
  --shadow-sheet: var(--shadow-sheet);
  --shadow-lift: var(--shadow-lift);
}
@layer base {
  html, body {
    font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
    font-size: 14px;
    line-height: 1.5;
    color: var(--foreground);
    background: transparent;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  *, *::before, *::after {
    box-sizing: border-box;
    border-color: var(--border);
  }
  button, input, select, textarea {
    accent-color: var(--primary);
  }
  :where(button, [role="button"], input, select, textarea):focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    height: 6px;
    border-radius: 9999px;
    background: var(--muted);
    border: 1px solid var(--border);
    cursor: pointer;
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    background: var(--primary);
    border: 2px solid var(--card);
    box-shadow: var(--shadow-sheet);
    cursor: pointer;
  }
  input[type="range"]::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    background: var(--primary);
    border: 2px solid var(--card);
    box-shadow: var(--shadow-sheet);
    cursor: pointer;
  }
}
`.trim();

export function widgetRuntimeStyles(): readonly WidgetRuntimeStyle[] {
  return [
    { type: "text/tailwindcss", css: tailwindThemeCss },
  ];
}

/** Deterministic FNV-1a 32-bit hash for widget height cache keys and island identities. */
export function widgetContentHash(code: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < code.length; index += 1) {
    hash ^= code.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function clampInlineWidgetHeight(height: number): number {
  if (!Number.isFinite(height) || height <= 0) return WIDGET_INLINE_MIN_HEIGHT;
  return Math.max(WIDGET_INLINE_MIN_HEIGHT, Math.min(WIDGET_INLINE_MAX_HEIGHT, Math.ceil(height)));
}

const heightCache = new Map<string, number>();
const heightCacheLimit = 128;

export function cachedWidgetHeight(code: string): number | null {
  return heightCache.get(widgetContentHash(code)) ?? null;
}

export function rememberWidgetHeight(code: string, height: number): number {
  const clamped = clampInlineWidgetHeight(height);
  const key = widgetContentHash(code);
  heightCache.delete(key);
  heightCache.set(key, clamped);
  if (heightCache.size > heightCacheLimit) {
    const oldest = heightCache.keys().next().value;
    if (oldest !== undefined) heightCache.delete(oldest);
  }
  return clamped;
}

export function clearWidgetHeightCache(): void {
  heightCache.clear();
}
