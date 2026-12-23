import { z } from "zod";
import { coreChannel } from "./core.ts";

export const modes = ["system", "light", "dark"] as const;
/** Theme colors follow hue-wheel order; graphite has no Radix hue and represents achromatic mode with the selected grayscale as accent. */
export const accentIds = ["blue", "cyan", "teal", "jade", "grass", "amber", "orange", "tomato", "crimson", "plum", "violet", "indigo", "graphite"] as const;
export const grayIds = ["gray", "slate", "sage", "olive", "sand", "mauve"] as const;
export const densities = ["compact", "standard", "comfortable"] as const;
export const streamingAnimations = ["none", "fade", "blur", "slide"] as const;
export const radii = ["none", "sm", "md", "lg"] as const;
export const canvasPatterns = ["dots", "lines", "cross", "none"] as const;
export const edgeStyles = ["default", "step", "smoothstep"] as const;
export type Scheme = "light" | "dark";
export type AccentId = (typeof accentIds)[number];
export type GrayId = (typeof grayIds)[number];

export const fontSizeRange = { min: 1, max: 100 } as const;
export const defaultFontSize = 12;
const fontFamilySchema = z.string().trim().min(1).max(128).nullable();

export const appearanceSchema = z.object({
  mode: z.enum(modes).catch("system"),
  accent: z.enum(accentIds).catch("graphite"),
  gray: z.enum(grayIds).catch("gray"),
  density: z.enum(densities).catch("standard"),
  streamingAnimation: z.enum(streamingAnimations).catch("blur"),
  /** Read entries fill platform-specific values when unset or invalid. */
  radius: z.enum(radii).optional().catch(undefined),
  canvas: z.enum(canvasPatterns).catch("dots"),
  edgeStyle: z.enum(edgeStyles).catch("default"),
  /** Local font family name; null means the system default stack. */
  uiFont: fontFamilySchema.catch(null),
  terminalFont: fontFamilySchema.catch(null),
  /** Terminal font size is fixed in px, independent of UI density and code font size. */
  terminalFontSize: z.number().min(fontSizeRange.min).max(fontSizeRange.max).catch(defaultFontSize),
  codeFont: fontFamilySchema.catch(null),
  /** Code font size in px; null follows surrounding UI text. */
  codeFontSize: z.number().min(fontSizeRange.min).max(fontSizeRange.max).nullable().catch(null),
});
export type Appearance = z.infer<typeof appearanceSchema> & { radius: (typeof radii)[number] };

/** Omitted patch fields stay absent; read fallbacks use catch rather than defaults that partial parsing would materialize. */
export const appearancePatchSchema = appearanceSchema.partial().strict();
export type AppearancePatch = z.infer<typeof appearancePatchSchema>;

export const appearanceGetChannel = coreChannel("appearance:get");
export const appearanceSetChannel = coreChannel("appearance:set");
export const appearanceChangedChannel = coreChannel("appearance:changed");

export interface AppearanceBridge {
  get(): Promise<Appearance>;
  set(patch: AppearancePatch): Promise<Appearance>;
  onChanged(listener: (appearance: Appearance) => void): () => void;
}
