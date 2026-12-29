/**
 * Host-styled UI kit and workbench presentation controls for Asterism plugins.
 * Built-in and external plugins share this single module; the host supplies the live implementation at runtime
 * through the renderer import map so every plugin inherits the active theme, density, motion, focus rings,
 * and Radix layer stack automatically.
 */
import type {
  ComponentProps,
  ComponentType,
  CSSProperties,
  KeyboardEvent,
  MouseEvent,
  Provider,
  ReactElement,
  ReactNode,
  Ref,
  RefObject,
  SVGProps,
} from "react";
import type {
  ConnectionPhase,
  McpServerState,
  McpToolSummary,
  ProviderUsageState,
  QuotaItem,
  ResourceRef,
  ThinkingLevel,
  ToolCompletion,
  ToolResult,
  UiMessage,
  UiText,
  UsageLevel,
} from "./contracts.ts";
import type {
  AnyToolRenderProps,
  I18n,
  RendererIslandPanelProps,
  RendererResourceLocationAction,
} from "./renderer.ts";
import type { ToolInvocationInfo } from "./tool-result.ts";

function hostUi<T>(name: string): T {
  const fn = () => {
    throw new Error(`@asterism-app/sdk/ui export "${name}" must be supplied by the Asterism host.`);
  };
  return new Proxy(fn, {
    get(_target, prop) {
      if (prop === "then" || prop === Symbol.toStringTag) return undefined;
      throw new Error(`@asterism-app/sdk/ui export "${name}" must be supplied by the Asterism host.`);
    },
  }) as unknown as T;
}

type UiComponent<P = Record<string, never>> = (props: P) => ReactNode;
type OverlaySide = "top" | "right" | "bottom" | "left";
type OverlayAlign = "start" | "center" | "end";
type FocusableTrigger = ComponentProps<"button"> & { asChild?: boolean };
type CheckedState = boolean | "indeterminate";
type ClassValue = string | number | bigint | boolean | null | undefined | ClassValue[] | Record<string, boolean | null | undefined>;

// ─── Utilities & Async Hooks ────────────────────────────────────────────────

export const cn: (...inputs: ClassValue[]) => string = hostUi("cn");

/**
 * Estimated host time in Unix milliseconds, anchored to workspace snapshots.
 * Subscribers share ticks at the given interval while the document is visible.
 * Pass false to sample without subscribing. Use recorded timestamps for settled results.
 */
export const useVisibleClock: (intervalMs: number, active?: boolean) => number = hostUi("useVisibleClock");

export interface ControlTiming {
  readonly busyDelay: number;
  readonly busyMinDuration: number;
  readonly successHold: number;
}
export type ControlPhase = "idle" | "loading" | "success" | "error";

export const useDelayedBusy: (
  busy: boolean,
  timing?: Partial<Pick<ControlTiming, "busyDelay" | "busyMinDuration">>,
) => boolean = hostUi("useDelayedBusy");

export const useOptimisticValue: <T>(
  value: T,
  commit: (next: T) => Promise<unknown>,
) => readonly [T, (next: T) => void, boolean] = hostUi("useOptimisticValue");

export const useLifetimeSignal: () => () => AbortSignal = hostUi("useLifetimeSignal");

export interface SettingsActionState {
  run: <T>(work: () => Promise<T>) => Promise<{ value: T } | null>;
  commit: <T>(work: () => Promise<T>) => Promise<{ value: T } | null>;
  busy: boolean;
  error: UiText | null;
}
export const useSettingsAction: (
  fallback: UiText,
  report?: (message: UiText) => void,
) => SettingsActionState = hostUi("useSettingsAction");

export const errorDisplay: (error: { code: string; message: string; display?: UiText }, fallback?: UiText) => UiText = hostUi("errorDisplay");
export const failureDisplay: (error: unknown, fallback: UiText) => UiText = hostUi("failureDisplay");
export const formatCount: (value: number, signDisplay?: "auto" | "exceptZero") => string = hostUi("formatCount");
export const characterCount: (text: string | readonly string[]) => number = hostUi("characterCount");
export const formatFileSize: (i18n: Pick<I18n, "formatNumber">, bytes: number) => string = hostUi("formatFileSize");

// ─── Actions & Buttons ──────────────────────────────────────────────────────

export type ButtonVariant = "default" | "destructive" | "outline" | "secondary" | "selected" | "ghost" | "link";
export type ButtonSize = "default" | "xs" | "sm" | "lg" | "inline" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant | null;
  size?: ButtonSize | null;
  asChild?: boolean;
}
export const Button: UiComponent<ButtonProps> = hostUi("Button");

export interface IconButtonProps extends ButtonProps {
  label: string;
  tooltip?: string;
}
export const IconButton: UiComponent<IconButtonProps> = hostUi("IconButton");

export interface StatefulControlProps {
  busy?: boolean;
  status?: ControlPhase;
  showSuccess?: boolean;
  failed?: boolean;
  interrupt?: boolean;
  busyLabel?: string;
  successLabel?: string;
  timing?: Partial<ControlTiming>;
}
export interface StatefulButtonProps extends Omit<ButtonProps, "asChild">, StatefulControlProps {}
export interface StatefulIconButtonProps extends StatefulButtonProps {
  label: string;
  tooltip?: string;
}
export const StatefulButton: UiComponent<StatefulButtonProps> = hostUi("StatefulButton");
export const StatefulIconButton: UiComponent<StatefulIconButtonProps> = hostUi("StatefulIconButton");

export type ToggleVariant = "default" | "outline";
export type ToggleSize = "default" | "sm" | "lg";

export interface ToggleProps extends ComponentProps<"button"> {
  variant?: ToggleVariant | null;
  size?: ToggleSize | null;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
  asChild?: boolean;
}
export const Toggle: UiComponent<ToggleProps> = hostUi("Toggle");

export type ToggleGroupProps = (
  | { type: "single"; value?: string; defaultValue?: string; onValueChange?: (value: string) => void }
  | { type: "multiple"; value?: string[]; defaultValue?: string[]; onValueChange?: (value: string[]) => void }
) & Omit<ComponentProps<"div">, "defaultValue" | "dir"> & {
  variant?: ToggleVariant | "segmented" | null;
  size?: ToggleSize | null;
  spacing?: number;
  disabled?: boolean;
  rovingFocus?: boolean;
  loop?: boolean;
  orientation?: "horizontal" | "vertical";
  dir?: "ltr" | "rtl";
};
export interface ToggleGroupItemProps extends Omit<ComponentProps<"button">, "value"> {
  value: string;
  variant?: ToggleVariant | null;
  size?: ToggleSize | null;
  asChild?: boolean;
}
export const ToggleGroup: UiComponent<ToggleGroupProps> = hostUi("ToggleGroup");
export const ToggleGroupItem: UiComponent<ToggleGroupItemProps> = hostUi("ToggleGroupItem");

// ─── Forms & Inputs ─────────────────────────────────────────────────────────

export const Input: UiComponent<ComponentProps<"input">> = hostUi("Input");
export const Textarea: UiComponent<ComponentProps<"textarea">> = hostUi("Textarea");
export interface LabelProps extends ComponentProps<"label"> {
  asChild?: boolean;
}
export const Label: UiComponent<LabelProps> = hostUi("Label");

export const InputGroup: UiComponent<ComponentProps<"div">> = hostUi("InputGroup");
export interface InputGroupAddonProps extends ComponentProps<"div"> {
  align?: "inline-start" | "inline-end" | "block-start" | "block-end" | null;
}
export const InputGroupAddon: UiComponent<InputGroupAddonProps> = hostUi("InputGroupAddon");
export interface InputGroupButtonProps extends Omit<ButtonProps, "size"> {
  size?: "xs" | "sm" | "icon-xs" | "icon-sm" | null;
}
export const InputGroupButton: UiComponent<InputGroupButtonProps> = hostUi("InputGroupButton");
export const InputGroupText: UiComponent<ComponentProps<"span">> = hostUi("InputGroupText");
export const InputGroupInput: UiComponent<ComponentProps<"input">> = hostUi("InputGroupInput");
export const InputGroupTextarea: UiComponent<ComponentProps<"textarea">> = hostUi("InputGroupTextarea");
export const Kbd: UiComponent<ComponentProps<"kbd">> = hostUi("Kbd");

export interface NumberInputProps {
  value: number | null;
  defaultValue: number | null;
  onValueChange: (value: number | null) => void;
  min: number;
  max: number;
  step?: number;
  precision?: number;
  unit?: string;
  emptyLabel?: string;
  locale: string;
  label: string;
  resetLabel: string;
  readOnly?: boolean;
  className?: string;
}
export const NumberInput: UiComponent<NumberInputProps> = hostUi("NumberInput");

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  variant?: "default" | "inline";
}
export const SearchInput: UiComponent<SearchInputProps> = hostUi("SearchInput");

export interface CheckboxProps extends Omit<ComponentProps<"button">, "checked" | "defaultChecked" | "value"> {
  checked?: CheckedState;
  defaultChecked?: CheckedState;
  required?: boolean;
  onCheckedChange?: (checked: CheckedState) => void;
  value?: string;
  name?: string;
  asChild?: boolean;
}
export const Checkbox: UiComponent<CheckboxProps> = hostUi("Checkbox");

export interface SwitchProps extends Omit<ComponentProps<"button">, "checked" | "defaultChecked" | "value"> {
  checked?: boolean;
  defaultChecked?: boolean;
  required?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  value?: string;
  name?: string;
  size?: "sm" | "default";
  asChild?: boolean;
}
export const Switch: UiComponent<SwitchProps> = hostUi("Switch");

export interface OptimisticSwitchProps extends Omit<SwitchProps, "checked" | "defaultChecked" | "onCheckedChange"> {
  checked: boolean;
  onCommit: (checked: boolean) => Promise<unknown>;
}
export const OptimisticSwitch: UiComponent<OptimisticSwitchProps> = hostUi("OptimisticSwitch");

export interface RadioGroupProps extends Omit<ComponentProps<"div">, "defaultValue" | "dir"> {
  name?: string;
  required?: boolean;
  disabled?: boolean;
  dir?: "ltr" | "rtl";
  orientation?: "horizontal" | "vertical";
  loop?: boolean;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  asChild?: boolean;
}
export interface RadioGroupItemProps extends Omit<ComponentProps<"button">, "value"> {
  value: string;
  required?: boolean;
  asChild?: boolean;
}
export const RadioGroup: UiComponent<RadioGroupProps> = hostUi("RadioGroup");
export const RadioGroupItem: UiComponent<RadioGroupItemProps> = hostUi("RadioGroupItem");

export interface SelectProps {
  children?: ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  dir?: "ltr" | "rtl";
  name?: string;
  autoComplete?: string;
  disabled?: boolean;
  required?: boolean;
}
export interface SelectTriggerProps extends ComponentProps<"button"> {
  size?: "sm" | "default";
  asChild?: boolean;
}
export interface SelectContentProps extends ComponentProps<"div"> {
  position?: "item-aligned" | "popper";
  side?: OverlaySide;
  sideOffset?: number;
  align?: OverlayAlign;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<OverlaySide, number>>;
  sticky?: "partial" | "always";
  hideWhenDetached?: boolean;
}
export interface SelectItemProps extends ComponentProps<"div"> {
  value: string;
  disabled?: boolean;
  textValue?: string;
}
export interface SelectValueProps extends ComponentProps<"span"> {
  placeholder?: ReactNode;
  asChild?: boolean;
}
export const Select: UiComponent<SelectProps> = hostUi("Select");
export const SelectGroup: UiComponent<ComponentProps<"div">> = hostUi("SelectGroup");
export const SelectValue: UiComponent<SelectValueProps> = hostUi("SelectValue");
export const SelectTrigger: UiComponent<SelectTriggerProps> = hostUi("SelectTrigger");
export const SelectContent: UiComponent<SelectContentProps> = hostUi("SelectContent");
export const SelectLabel: UiComponent<ComponentProps<"div">> = hostUi("SelectLabel");
export const SelectItem: UiComponent<SelectItemProps> = hostUi("SelectItem");
export const SelectSeparator: UiComponent<ComponentProps<"div">> = hostUi("SelectSeparator");

export interface FieldProps extends ComponentProps<"div"> {
  orientation?: "vertical" | "horizontal" | "responsive" | null;
}
export interface FieldLegendProps extends ComponentProps<"legend"> {
  variant?: "legend" | "label";
}
export interface FieldErrorProps extends ComponentProps<"div"> {
  errors?: Array<{ message?: string } | undefined>;
}
export const Field: UiComponent<FieldProps> = hostUi("Field");
export const FieldSet: UiComponent<ComponentProps<"fieldset">> = hostUi("FieldSet");
export const FieldLegend: UiComponent<FieldLegendProps> = hostUi("FieldLegend");
export const FieldGroup: UiComponent<ComponentProps<"div">> = hostUi("FieldGroup");
export const FieldContent: UiComponent<ComponentProps<"div">> = hostUi("FieldContent");
export const FieldLabel: UiComponent<LabelProps> = hostUi("FieldLabel");
export const FieldTitle: UiComponent<ComponentProps<"div">> = hostUi("FieldTitle");
export const FieldDescription: UiComponent<ComponentProps<"p">> = hostUi("FieldDescription");
export const FieldSeparator: UiComponent<ComponentProps<"div">> = hostUi("FieldSeparator");
export const FieldError: UiComponent<FieldErrorProps> = hostUi("FieldError");

export interface WheelPickerProps {
  value: number;
  count: number;
  onValueChange: (value: number) => void;
  label: string;
  format?: (value: number) => string;
  rows?: 3 | 5;
  disabled?: boolean;
  className?: string;
}
export const WheelPicker: UiComponent<WheelPickerProps> = hostUi("WheelPicker");

export interface CreationFormProps {
  busy: boolean;
  submitLabel?: UiText;
  formRef?: Ref<HTMLFormElement>;
  disabled?: boolean;
  validate?: () => boolean;
  onSubmit: () => Promise<boolean>;
  onCancel: () => void;
  children: ReactNode;
}
export const CreationForm: UiComponent<CreationFormProps> = hostUi("CreationForm");

// ─── Feedback & Status ──────────────────────────────────────────────────────

export interface AlertProps extends ComponentProps<"div"> {
  variant?: "default" | "destructive" | null;
}
export const Alert: UiComponent<AlertProps> = hostUi("Alert");
export const AlertTitle: UiComponent<ComponentProps<"div">> = hostUi("AlertTitle");
export const AlertDescription: UiComponent<ComponentProps<"div">> = hostUi("AlertDescription");

export type BadgeVariant = "default" | "secondary" | "destructive" | "success" | "warning" | "outline" | "ghost" | "link";
export interface BadgeProps extends ComponentProps<"span"> {
  variant?: BadgeVariant | null;
  asChild?: boolean;
}
export const Badge: UiComponent<BadgeProps> = hostUi("Badge");

export type StatusTone = "success" | "warning" | "error" | "progress" | "neutral";
export interface StatusIconProps {
  tone: StatusTone;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  still?: boolean;
  className?: string;
}
export interface StatusBadgeProps extends Omit<BadgeProps, "variant" | "asChild"> {
  tone: StatusTone;
  still?: boolean;
}
export interface StatusTextProps {
  tone: StatusTone;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  children: ReactNode;
  className?: string;
}
export interface StatusLabelProps {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
}
export const StatusIcon: UiComponent<StatusIconProps> = hostUi("StatusIcon");
export const StatusBadge: UiComponent<StatusBadgeProps> = hostUi("StatusBadge");
export const StatusText: UiComponent<StatusTextProps> = hostUi("StatusText");
export const StatusLabel: UiComponent<StatusLabelProps> = hostUi("StatusLabel");

export const Spinner: UiComponent<ComponentProps<"svg">> = hostUi("Spinner");

export interface ProgressProps extends ComponentProps<"div"> {
  value?: number | null;
  max?: number;
  getValueLabel?: (value: number, max: number) => string;
}
export const Progress: UiComponent<ProgressProps> = hostUi("Progress");

export interface ProgressRingProps extends Omit<ComponentProps<"svg">, "children"> {
  value: number | "indeterminate" | null;
}
export const ProgressRing: UiComponent<ProgressRingProps> = hostUi("ProgressRing");

export const Skeleton: UiComponent<ComponentProps<"div">> = hostUi("Skeleton");

/** Image or fallback mark in a circle; a group overlaps its members and masks each gap so any background shows through. */
export interface AvatarProps extends ComponentProps<"span"> {
  size?: "default" | "sm" | "lg";
  asChild?: boolean;
}
export interface AvatarImageProps extends ComponentProps<"img"> {
  onLoadingStatusChange?: (status: "idle" | "loading" | "loaded" | "error") => void;
}
export interface AvatarFallbackProps extends ComponentProps<"span"> {
  /** Milliseconds to wait for the image before showing the fallback. */
  delayMs?: number;
}
export const Avatar: UiComponent<AvatarProps> = hostUi("Avatar");
export const AvatarImage: UiComponent<AvatarImageProps> = hostUi("AvatarImage");
export const AvatarFallback: UiComponent<AvatarFallbackProps> = hostUi("AvatarFallback");
export const AvatarBadge: UiComponent<ComponentProps<"span">> = hostUi("AvatarBadge");
export const AvatarGroup: UiComponent<ComponentProps<"div">> = hostUi("AvatarGroup");
export const AvatarGroupCount: UiComponent<ComponentProps<"div">> = hostUi("AvatarGroupCount");

/** A number whose changed digits roll to the new value in the interface locale; unchanged digits stay still. */
export interface NumberFlowProps {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}
export const NumberFlow: UiComponent<NumberFlowProps> = hostUi("NumberFlow");

export interface EmptyStateProps {
  icon?: ReactNode;
  label: ReactNode;
  action?: ReactNode;
  className?: string;
}
export const EmptyState: UiComponent<EmptyStateProps> = hostUi("EmptyState");

export type PageStateKind = "loading" | "empty" | "unavailable" | "error";
export interface PageStateProps {
  kind: PageStateKind;
  title: string;
  body?: string;
  action?: ReactNode;
  className?: string;
}
export const PageState: UiComponent<PageStateProps> = hostUi("PageState");

export interface MarkerProps extends ComponentProps<"div"> {
  variant?: "default" | "separator" | "border" | null;
  asChild?: boolean;
}
export const Marker: UiComponent<MarkerProps> = hostUi("Marker");
export const MarkerIcon: UiComponent<ComponentProps<"span">> = hostUi("MarkerIcon");
export const MarkerContent: UiComponent<ComponentProps<"span">> = hostUi("MarkerContent");

export const SwatchGroup: UiComponent<RadioGroupProps> = hostUi("SwatchGroup");
export interface SwatchProps {
  value: string;
  label: string;
  children: ReactNode;
  className?: string;
}
export const ColorSwatch: UiComponent<SwatchProps> = hostUi("ColorSwatch");
export const TileSwatch: UiComponent<SwatchProps> = hostUi("TileSwatch");

export const BrandMark: UiComponent<SVGProps<SVGSVGElement>> = hostUi("BrandMark");

// ─── Layout, Lists, Tabs & Settings ─────────────────────────────────────────

export interface SeparatorProps extends ComponentProps<"div"> {
  orientation?: "horizontal" | "vertical";
  decorative?: boolean;
}
export const Separator: UiComponent<SeparatorProps> = hostUi("Separator");

export const Card: UiComponent<ComponentProps<"div">> = hostUi("Card");
export const CardTitle: UiComponent<ComponentProps<"div">> = hostUi("CardTitle");
export const CardDescription: UiComponent<ComponentProps<"div">> = hostUi("CardDescription");
export const CardAction: UiComponent<ComponentProps<"div">> = hostUi("CardAction");
export const CardContent: UiComponent<ComponentProps<"div">> = hostUi("CardContent");
export const CardFooter: UiComponent<ComponentProps<"div">> = hostUi("CardFooter");

export interface ItemProps extends ComponentProps<"div"> {
  variant?: "default" | "outline" | "muted" | null;
  size?: "default" | "sm" | null;
  asChild?: boolean;
}
export interface ItemMediaProps extends ComponentProps<"div"> {
  variant?: "default" | "icon" | "image" | null;
}
export const Item: UiComponent<ItemProps> = hostUi("Item");
export const ItemGroup: UiComponent<ComponentProps<"div">> = hostUi("ItemGroup");
export const ItemSeparator: UiComponent<SeparatorProps> = hostUi("ItemSeparator");
export const ItemMedia: UiComponent<ItemMediaProps> = hostUi("ItemMedia");
export const ItemContent: UiComponent<ComponentProps<"div">> = hostUi("ItemContent");
export const ItemTitle: UiComponent<ComponentProps<"div">> = hostUi("ItemTitle");
export const ItemDescription: UiComponent<ComponentProps<"p">> = hostUi("ItemDescription");
export const ItemActions: UiComponent<ComponentProps<"div">> = hostUi("ItemActions");
export const ItemHeader: UiComponent<ComponentProps<"div">> = hostUi("ItemHeader");
export const ItemFooter: UiComponent<ComponentProps<"div">> = hostUi("ItemFooter");

export interface SettingsSectionProps {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}
export interface SettingsGroupProps {
  children: ReactNode;
  className?: string;
}
export interface SettingsRowProps {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}
export const SettingsSection: UiComponent<SettingsSectionProps> = hostUi("SettingsSection");
export const SettingsGroup: UiComponent<SettingsGroupProps> = hostUi("SettingsGroup");
export const SettingsRow: UiComponent<SettingsRowProps> = hostUi("SettingsRow");

export interface ListRowProps {
  title: ReactNode;
  description?: ReactNode;
  media?: ReactNode;
  mediaVariant?: "default" | "icon";
  tooltip?: string;
  fullTitle?: string;
  trailing?: ReactNode;
  leadingActions?: ReactNode;
  actions?: ReactNode;
  descriptionLines?: 1 | 2;
  opens?: boolean;
  details?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  inactive?: boolean;
  onOpen: (origin: HTMLElement, event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  contentClassName?: string;
  variant?: "default" | "navigation";
  size?: "default" | "sm";
  buttonProps?: Omit<ComponentProps<"button">, "children" | "onClick" | "disabled">;
}
export const ListRow: UiComponent<ListRowProps> = hostUi("ListRow");
export const ListRowAction: UiComponent<Omit<ButtonProps, "variant" | "size">> = hostUi("ListRowAction");

export type PanelListEntry<T> =
  | { kind: "heading"; key: string; title: ReactNode; meta?: ReactNode }
  | { kind: "item"; key: string; item: T };
export interface PanelListProps<T> {
  entries: readonly PanelListEntry<T>[];
  renderItem: (item: T) => ReactNode;
  notice?: ReactNode;
  state?: ReactNode;
}
export const PanelList: <T>(props: PanelListProps<T>) => ReactNode = hostUi("PanelList");

export interface ScrollAreaProps extends Omit<ComponentProps<"div">, "dir"> {
  dir?: "ltr" | "rtl";
  viewportRef?: Ref<HTMLDivElement>;
  viewportClassName?: string;
  viewportProps?: ComponentProps<"div">;
  contentClassName?: string;
  orientation?: "vertical" | "horizontal" | "both";
  type?: "auto" | "always" | "scroll" | "hover";
  scrollHideDelay?: number;
}
export const ScrollArea: UiComponent<ScrollAreaProps> = hostUi("ScrollArea");

export interface VirtualListHandle {
  readonly scrollOffset: number;
  readonly scrollSize: number;
  readonly viewportSize: number;
  scrollToIndex(index: number, opts?: { align?: "start" | "center" | "end" | "nearest"; smooth?: boolean; offset?: number }): void;
  scrollTo(offset: number): void;
  scrollBy(offset: number): void;
}
export interface VirtualListProps<T> {
  ref?: Ref<VirtualListHandle>;
  data: readonly T[];
  children: (item: T, index: number) => ReactElement;
  className?: string;
  style?: CSSProperties;
  viewportClassName?: string;
  viewportProps?: ComponentProps<"div">;
  horizontal?: boolean;
  itemSize?: number;
  shift?: boolean;
  overscan?: number;
  bufferSize?: number;
  startMargin?: number;
  keepMounted?: number[];
  onScroll?: (offset: number) => void;
  onScrollEnd?: () => void;
}
export const VirtualList: <T>(props: VirtualListProps<T>) => ReactNode = hostUi("VirtualList");

export interface TabsProps extends Omit<ComponentProps<"div">, "defaultValue" | "dir"> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  orientation?: "horizontal" | "vertical";
  dir?: "ltr" | "rtl";
  activationMode?: "automatic" | "manual";
}
export interface TabsListProps extends ComponentProps<"div"> {
  variant?: "default" | "line" | null;
  loop?: boolean;
}
export interface TabsTriggerProps extends Omit<ComponentProps<"button">, "value"> {
  value: string;
  asChild?: boolean;
}
export interface TabsContentProps extends ComponentProps<"div"> {
  value: string;
  forceMount?: true;
}
export const Tabs: UiComponent<TabsProps> = hostUi("Tabs");
export const TabsList: UiComponent<TabsListProps> = hostUi("TabsList");
export const TabsTrigger: UiComponent<TabsTriggerProps> = hostUi("TabsTrigger");
export const TabsContent: UiComponent<TabsContentProps> = hostUi("TabsContent");

export interface CollapsibleProps extends ComponentProps<"div"> {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  asChild?: boolean;
}
export interface CollapsibleContentProps extends ComponentProps<"div"> {
  forceMount?: true;
  asChild?: boolean;
}
export const Collapsible: UiComponent<CollapsibleProps> = hostUi("Collapsible");
export const CollapsibleTrigger: UiComponent<FocusableTrigger> = hostUi("CollapsibleTrigger");
export const CollapsibleContent: UiComponent<CollapsibleContentProps> = hostUi("CollapsibleContent");

// ─── Overlays, Menus & Command Palette ──────────────────────────────────────

export interface TooltipProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  delayDuration?: number;
  disableHoverableContent?: boolean;
}
export interface TooltipContentProps extends ComponentProps<"div"> {
  side?: OverlaySide;
  sideOffset?: number;
  align?: OverlayAlign;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<OverlaySide, number>>;
  sticky?: "partial" | "always";
  hideWhenDetached?: boolean;
  forceMount?: true;
}
export const Tooltip: UiComponent<TooltipProps> = hostUi("Tooltip");
export const TooltipTrigger: UiComponent<FocusableTrigger> = hostUi("TooltipTrigger");
export const TooltipContent: UiComponent<TooltipContentProps> = hostUi("TooltipContent");

export const textClipped: (element: Element | null) => boolean = hostUi("textClipped");
export interface TooltipHintProps {
  content?: ReactNode;
  showWhen?: (trigger: HTMLElement) => boolean;
  children: ReactElement;
}
export const TooltipHint: UiComponent<TooltipHintProps> = hostUi("TooltipHint");

export interface HoverCardProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  openDelay?: number;
  closeDelay?: number;
}
export interface HoverCardContentProps extends ComponentProps<"div"> {
  side?: OverlaySide;
  sideOffset?: number;
  align?: OverlayAlign;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<OverlaySide, number>>;
  forceMount?: true;
}
export const HoverCard: UiComponent<HoverCardProps> = hostUi("HoverCard");
export const HoverCardTrigger: UiComponent<ComponentProps<"a"> & { asChild?: boolean }> = hostUi("HoverCardTrigger");
export const HoverCardContent: UiComponent<HoverCardContentProps> = hostUi("HoverCardContent");

export interface PopoverProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
}
export interface PopoverContentProps extends ComponentProps<"div"> {
  side?: OverlaySide;
  sideOffset?: number;
  align?: OverlayAlign;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<OverlaySide, number>>;
  sticky?: "partial" | "always";
  hideWhenDetached?: boolean;
  forceMount?: true;
  motionPreset?: "command";
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: globalThis.KeyboardEvent) => void;
  onPointerDownOutside?: (event: Event) => void;
  onInteractOutside?: (event: Event) => void;
}
export const Popover: UiComponent<PopoverProps> = hostUi("Popover");
export const PopoverTrigger: UiComponent<FocusableTrigger> = hostUi("PopoverTrigger");
export const PopoverAnchor: UiComponent<ComponentProps<"div"> & { asChild?: boolean }> = hostUi("PopoverAnchor");
export const PopoverContent: UiComponent<PopoverContentProps> = hostUi("PopoverContent");
export const PopoverHeader: UiComponent<ComponentProps<"div">> = hostUi("PopoverHeader");
export const PopoverTitle: UiComponent<ComponentProps<"h2">> = hostUi("PopoverTitle");
export const PopoverDescription: UiComponent<ComponentProps<"p">> = hostUi("PopoverDescription");

export type DialogSize = "default" | "compact" | "form" | "wide" | "preview";
/** Keep the slot mounted around one conditional dialog, including its stateful owner. */
export const DialogSlot: UiComponent<{ children: ReactElement | null | undefined | false }> = hostUi("DialogSlot");

/** true closes, false keeps the dialog open, UiText presents an inline failure. */
export type DialogResult = boolean | UiText;
interface ActionDialogProps {
  /** Defaults to true inside a conditional DialogSlot. */
  open?: boolean;
  title: UiText;
  action: UiText;
  disabled?: boolean;
  error?: UiText | null;
  onClose(): void;
  onRestoreFocus?(): void;
  children?: ReactNode | ((busy: boolean) => ReactNode);
}
export interface FormDialogProps extends ActionDialogProps {
  size?: DialogSize;
  description?: UiText;
  summary?: ReactNode;
  formRef?: Ref<HTMLFormElement>;
  onSubmit(): Promise<DialogResult>;
}
export interface ConfirmDialogProps extends ActionDialogProps {
  description: UiText;
  destructive?: boolean;
  onConfirm(): Promise<DialogResult>;
}
export const FormDialog: UiComponent<FormDialogProps> = hostUi("FormDialog");
export const ConfirmDialog: UiComponent<ConfirmDialogProps> = hostUi("ConfirmDialog");

export interface DialogProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
}
export interface DialogContentProps extends ComponentProps<"div"> {
  size?: DialogSize;
  showCloseButton?: boolean;
  forceMount?: true;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: globalThis.KeyboardEvent) => void;
  onPointerDownOutside?: (event: Event) => void;
  onInteractOutside?: (event: Event) => void;
}
export interface DialogFooterProps extends ComponentProps<"div"> {
  showCloseButton?: boolean;
}
export const Dialog: UiComponent<DialogProps> = hostUi("Dialog");
export const DialogTrigger: UiComponent<FocusableTrigger> = hostUi("DialogTrigger");
export const DialogClose: UiComponent<FocusableTrigger> = hostUi("DialogClose");
export const DialogContent: UiComponent<DialogContentProps> = hostUi("DialogContent");
export const DialogHeader: UiComponent<ComponentProps<"div">> = hostUi("DialogHeader");
export const DialogFooter: UiComponent<DialogFooterProps> = hostUi("DialogFooter");
export const DialogTitle: UiComponent<ComponentProps<"h2">> = hostUi("DialogTitle");
export const DialogDescription: UiComponent<ComponentProps<"p">> = hostUi("DialogDescription");

export interface AlertDialogProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}
export interface AlertDialogContentProps extends ComponentProps<"div"> {
  size?: "default" | "sm";
  forceMount?: true;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: globalThis.KeyboardEvent) => void;
}
export interface AlertDialogButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant | null;
  size?: ButtonSize | null;
  asChild?: boolean;
}
export const AlertDialog: UiComponent<AlertDialogProps> = hostUi("AlertDialog");
export const AlertDialogTrigger: UiComponent<FocusableTrigger> = hostUi("AlertDialogTrigger");
export const AlertDialogContent: UiComponent<AlertDialogContentProps> = hostUi("AlertDialogContent");
export const AlertDialogHeader: UiComponent<ComponentProps<"div">> = hostUi("AlertDialogHeader");
export const AlertDialogFooter: UiComponent<ComponentProps<"div">> = hostUi("AlertDialogFooter");
export const AlertDialogTitle: UiComponent<ComponentProps<"h2">> = hostUi("AlertDialogTitle");
export const AlertDialogDescription: UiComponent<ComponentProps<"p">> = hostUi("AlertDialogDescription");
export const AlertDialogAction: UiComponent<AlertDialogButtonProps> = hostUi("AlertDialogAction");
export const AlertDialogCancel: UiComponent<AlertDialogButtonProps> = hostUi("AlertDialogCancel");

export interface MenuRootProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
  dir?: "ltr" | "rtl";
}
export interface MenuContentProps extends ComponentProps<"div"> {
  side?: OverlaySide;
  sideOffset?: number;
  align?: OverlayAlign;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<OverlaySide, number>>;
  loop?: boolean;
  forceMount?: true;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: globalThis.KeyboardEvent) => void;
  onPointerDownOutside?: (event: Event) => void;
  onInteractOutside?: (event: Event) => void;
}
export interface MenuItemProps extends Omit<ComponentProps<"div">, "onSelect"> {
  disabled?: boolean;
  textValue?: string;
  onSelect?: (event: Event) => void;
  inset?: boolean;
  variant?: "default" | "destructive";
  asChild?: boolean;
}
export interface MenuCheckboxItemProps extends Omit<MenuItemProps, "variant"> {
  checked?: CheckedState;
  onCheckedChange?: (checked: boolean) => void;
}
export interface MenuRadioGroupProps extends ComponentProps<"div"> {
  value?: string;
  onValueChange?: (value: string) => void;
}
export interface MenuRadioItemProps extends Omit<MenuItemProps, "variant"> {
  value: string;
}
export interface MenuLabelProps extends ComponentProps<"div"> {
  inset?: boolean;
}
export interface MenuSubProps {
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}
export interface MenuSubTriggerProps extends ComponentProps<"div"> {
  disabled?: boolean;
  textValue?: string;
  inset?: boolean;
}

export type MenuSubContentProps = Omit<MenuContentProps, "side" | "align">;

export const DropdownMenu: UiComponent<MenuRootProps> = hostUi("DropdownMenu");
export const DropdownMenuTrigger: UiComponent<FocusableTrigger> = hostUi("DropdownMenuTrigger");
export const DropdownMenuContent: UiComponent<MenuContentProps> = hostUi("DropdownMenuContent");
export const DropdownMenuGroup: UiComponent<ComponentProps<"div">> = hostUi("DropdownMenuGroup");
export const DropdownMenuItem: UiComponent<MenuItemProps> = hostUi("DropdownMenuItem");
export const DropdownMenuCheckboxItem: UiComponent<MenuCheckboxItemProps> = hostUi("DropdownMenuCheckboxItem");
export const DropdownMenuRadioGroup: UiComponent<MenuRadioGroupProps> = hostUi("DropdownMenuRadioGroup");
export const DropdownMenuRadioItem: UiComponent<MenuRadioItemProps> = hostUi("DropdownMenuRadioItem");
export const DropdownMenuLabel: UiComponent<MenuLabelProps> = hostUi("DropdownMenuLabel");
export const DropdownMenuSeparator: UiComponent<ComponentProps<"div">> = hostUi("DropdownMenuSeparator");
export const DropdownMenuShortcut: UiComponent<ComponentProps<"span">> = hostUi("DropdownMenuShortcut");
export const DropdownMenuSub: UiComponent<MenuSubProps> = hostUi("DropdownMenuSub");
export const DropdownMenuSubTrigger: UiComponent<MenuSubTriggerProps> = hostUi("DropdownMenuSubTrigger");
export const DropdownMenuSubContent: UiComponent<MenuSubContentProps> = hostUi("DropdownMenuSubContent");

export interface ContextMenuProps {
  children?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
  dir?: "ltr" | "rtl";
}
export const ContextMenu: UiComponent<ContextMenuProps> = hostUi("ContextMenu");
export const ContextMenuTrigger: UiComponent<ComponentProps<"span"> & { disabled?: boolean; asChild?: boolean }> = hostUi("ContextMenuTrigger");
export const ContextMenuContent: UiComponent<MenuContentProps> = hostUi("ContextMenuContent");
export const ContextMenuGroup: UiComponent<ComponentProps<"div">> = hostUi("ContextMenuGroup");
export const ContextMenuItem: UiComponent<MenuItemProps> = hostUi("ContextMenuItem");
export const ContextMenuCheckboxItem: UiComponent<MenuCheckboxItemProps> = hostUi("ContextMenuCheckboxItem");
export const ContextMenuRadioGroup: UiComponent<MenuRadioGroupProps> = hostUi("ContextMenuRadioGroup");
export const ContextMenuRadioItem: UiComponent<MenuRadioItemProps> = hostUi("ContextMenuRadioItem");
export const ContextMenuLabel: UiComponent<MenuLabelProps> = hostUi("ContextMenuLabel");
export const ContextMenuSeparator: UiComponent<ComponentProps<"div">> = hostUi("ContextMenuSeparator");
export const ContextMenuShortcut: UiComponent<ComponentProps<"span">> = hostUi("ContextMenuShortcut");
export const ContextMenuSub: UiComponent<MenuSubProps> = hostUi("ContextMenuSub");
export const ContextMenuSubTrigger: UiComponent<MenuSubTriggerProps> = hostUi("ContextMenuSubTrigger");
export const ContextMenuSubContent: UiComponent<MenuSubContentProps> = hostUi("ContextMenuSubContent");

export interface ActionMenuProps {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
}
export interface ActionMenuTargetProps extends ComponentProps<"span"> {
  asChild?: boolean;
  blankOnly?: boolean;
  disabled?: boolean;
}
export const ActionMenu: UiComponent<ActionMenuProps> = hostUi("ActionMenu");
export const ActionMenuTarget: UiComponent<ActionMenuTargetProps> = hostUi("ActionMenuTarget");
export const ActionMenuTrigger: UiComponent<FocusableTrigger> = hostUi("ActionMenuTrigger");
export const ActionMenuContent: UiComponent<MenuContentProps> = hostUi("ActionMenuContent");
export const ActionMenuGroup: UiComponent<ComponentProps<"div">> = hostUi("ActionMenuGroup");
export const ActionMenuItem: UiComponent<MenuItemProps> = hostUi("ActionMenuItem");
export const ActionMenuCheckboxItem: UiComponent<MenuCheckboxItemProps> = hostUi("ActionMenuCheckboxItem");
export const ActionMenuToggleItem: UiComponent<MenuCheckboxItemProps> = hostUi("ActionMenuToggleItem");
export const ActionMenuRadioGroup: UiComponent<MenuRadioGroupProps> = hostUi("ActionMenuRadioGroup");
export const ActionMenuRadioItem: UiComponent<MenuRadioItemProps> = hostUi("ActionMenuRadioItem");
export const ActionMenuSeparator: UiComponent<ComponentProps<"div">> = hostUi("ActionMenuSeparator");
export const ActionMenuSub: UiComponent<MenuSubProps> = hostUi("ActionMenuSub");
export const ActionMenuSubTrigger: UiComponent<MenuSubTriggerProps> = hostUi("ActionMenuSubTrigger");
export const ActionMenuSubContent: UiComponent<MenuSubContentProps> = hostUi("ActionMenuSubContent");

export interface CommandProps extends Omit<ComponentProps<"div">, "value" | "defaultValue"> {
  label?: string;
  shouldFilter?: boolean;
  filter?: (value: string, search: string, keywords?: string[]) => number;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  loop?: boolean;
  disablePointerSelection?: boolean;
}
export interface CommandInputProps extends Omit<ComponentProps<"input">, "value" | "onChange"> {
  value?: string;
  onValueChange?: (search: string) => void;
}
export interface CommandListProps extends ComponentProps<"div"> {
  animateHeight?: boolean;
  label?: string;
}
export interface CommandGroupProps extends ComponentProps<"div"> {
  heading?: ReactNode;
  value?: string;
  forceMount?: boolean;
}
export interface CommandItemProps extends Omit<ComponentProps<"div">, "onSelect"> {
  disabled?: boolean;
  onSelect?: (value: string) => void;
  value?: string;
  keywords?: string[];
  forceMount?: boolean;
}
export const Command: UiComponent<CommandProps> = hostUi("Command");
export const CommandInput: UiComponent<CommandInputProps> = hostUi("CommandInput");
export const CommandList: UiComponent<CommandListProps> = hostUi("CommandList");
export const CommandEmpty: UiComponent<ComponentProps<"div">> = hostUi("CommandEmpty");
export const CommandGroup: UiComponent<CommandGroupProps> = hostUi("CommandGroup");
export const CommandSeparator: UiComponent<ComponentProps<"div">> = hostUi("CommandSeparator");
export const CommandItem: UiComponent<CommandItemProps> = hostUi("CommandItem");
export const CommandShortcut: UiComponent<ComponentProps<"span">> = hostUi("CommandShortcut");

export const CommandBack: UiComponent<{ label: string; onBack(): void }> = hostUi("CommandBack");
export const isCommandBackKey: (event: KeyboardEvent, search: string) => boolean = hostUi("isCommandBackKey");
export const useCommandPageMotion: <T extends HTMLElement>(page: string, depth: number) => RefObject<T | null> = hostUi("useCommandPageMotion");
export const filterCommandLabels: (value: string, search: string, keywords?: string[]) => number = hostUi("filterCommandLabels");
export const commandMotion: {
  readonly enter: number;
  readonly exit: number;
  readonly resize: number;
  readonly page: number;
  readonly ease: readonly [number, number, number, number];
  readonly exitEase: readonly [number, number, number, number];
  readonly pageEase: readonly [number, number, number, number];
  readonly enterScale: number;
  readonly exitScale: number;
  readonly enterOffset: number;
  readonly exitOffset: number;
  readonly pageOffset: number;
} = hostUi("commandMotion");
export const commandMotionStyle: CSSProperties = hostUi("commandMotionStyle");
export const commandResizeTransition: string = hostUi("commandResizeTransition");
export const commandSurfaceMotion: (reducedMotion: boolean, side?: "top" | "bottom") => {
  initial: false | { opacity: number; scale: number; y: number };
  animate: { opacity: number; scale: number; y: number };
  exit: { opacity: number; scale: number; y: number; transition: { duration: number; ease: readonly [number, number, number, number] } };
  transition: { duration: number; ease: readonly [number, number, number, number] };
} = hostUi("commandSurfaceMotion");
export const commandPageVariants: {
  readonly enter: (direction: number) => { opacity: number; x: number };
  readonly center: { readonly opacity: number; readonly x: number; readonly pointerEvents: "auto"; readonly transition: { readonly type: "tween"; readonly duration: number; readonly ease: readonly [number, number, number, number] } };
  readonly exit: (direction: number) => { readonly opacity: number; readonly x: number; readonly pointerEvents: "none"; readonly transition: { readonly type: "tween"; readonly duration: number; readonly ease: readonly [number, number, number, number] } };
} = hostUi("commandPageVariants");
export const reducedCommandPageVariants: {
  readonly enter: { readonly opacity: number; readonly x: number };
  readonly center: { readonly opacity: number; readonly x: number; readonly pointerEvents: "auto"; readonly transition: { readonly duration: number } };
  readonly exit: { readonly opacity: number; readonly x: number; readonly pointerEvents: "none"; readonly transition: { readonly duration: number } };
} = hostUi("reducedCommandPageVariants");
export const useCommandContentHeight: (page: string) => { ref: (node: HTMLDivElement | null) => void; height: number | undefined } = hostUi("useCommandContentHeight");
export const commandRow: string = hostUi("commandRow");
export const commandHeading: string = hostUi("commandHeading");
export const commandDetail: string = hostUi("commandDetail");
export const commandEmpty: string = hostUi("commandEmpty");

// ─── Dynamic Island ──────────────────────────────────────────────────────────

export interface IslandOrbitProps {
  /** A working activity can identify the tool inside the orbit. */
  icon?: ReactNode;
  identity?: string;
  state: "thinking" | "working" | "writing" | "waiting" | "success" | "error" | "idle";
}
/** A decorative activity indicator. Provide the status in the surrounding view. */
export const IslandOrbit: UiComponent<IslandOrbitProps> = hostUi("IslandOrbit");

export interface IslandLineProps {
  /** Keep stable across text deltas; change for a new activity or summary. */
  identity: string;
  text: string;
  /** Activities flip upward by default. Stream follows the text tail; reveal wipes in from the right and pans an overflowing line back and forth. */
  mode?: "flip" | "stream" | "reveal";
}
export const IslandLine: UiComponent<IslandLineProps> = hostUi("IslandLine");

export interface IslandMessageProps {
  /** Identifies the message, not the current revision of its content. */
  identity: string;
  children: ReactNode;
}
/** Transition between successive messages in normal flow. The surrounding reading surface owns scrolling. */
export const IslandMessage: UiComponent<IslandMessageProps> = hostUi("IslandMessage");

export interface IslandComposerProps {
  /** The send action, its pending receipt and any accepted input still awaiting delivery. */
  mode?: "send" | "steer" | "follow";
  sending?: boolean;
  queued?: boolean;
  invalid?: boolean;
  value: string;
  onChange(value: string): void;
  onSend(): void;
  placeholder: string;
  sendLabel: string;
  disabled?: boolean;
}
/** Controlled quick reply. Enter sends nonblank text; Shift+Enter inserts a newline. */
export const IslandComposer: UiComponent<IslandComposerProps> = hostUi("IslandComposer");

// ─── Workbench Presentation & Rich Viewers ──────────────────────────────────

export interface HeaderExcerptProps {
  /** Full value. Only a bounded, single-line prefix is rendered; keep the full value in the body. */
  text: string;
  /** Maximum number of visible characters before the ellipsis. Defaults to 160. */
  maxCharacters?: number;
  /** Inherit the title's font for prose, or opt into monospace for code. */
  font?: "inherit" | "mono";
}
export const HeaderExcerpt: UiComponent<HeaderExcerptProps> = hostUi("HeaderExcerpt");
export const headerExcerptText: (text: string, maxCharacters?: number) => string = hostUi("headerExcerptText");

export interface StreamingScrollAreaProps {
  children: ReactNode;
  /** Localized accessible name for the scrolling region. */
  label: string;
  /** Optional plugin layout class for the outer element. */
  className?: string;
  /** Used only at mount; keep the component mounted to preserve position when the content settles. Defaults to end. */
  initialScrollPosition?: "start" | "end";
}
export const StreamingScrollArea: UiComponent<StreamingScrollAreaProps> = hostUi("StreamingScrollArea");
export const StreamingPreview: UiComponent<{ active?: boolean; children: ReactNode }> = hostUi("StreamingPreview");

export interface MessageScrollerProviderProps {
  children?: ReactNode;
  autoScroll?: boolean;
  defaultScrollPosition?: "start" | "end";
  scrollEdgeThreshold?: number;
  scrollPreviousItemPeek?: number;
  scrollMargin?: number;
}
export interface MessageScrollerButtonProps extends Omit<ButtonProps, "children"> {
  direction?: "start" | "end";
  behavior?: ScrollBehavior;
  children?: ReactNode;
}
export const MessageScrollerProvider: UiComponent<MessageScrollerProviderProps> = hostUi("MessageScrollerProvider");
export const MessageScroller: UiComponent<ComponentProps<"div">> = hostUi("MessageScroller");
export const MessageScrollerViewport: UiComponent<ComponentProps<"div"> & { preserveScrollOnPrepend?: boolean }> = hostUi("MessageScrollerViewport");
export const MessageScrollerContent: UiComponent<ComponentProps<"div">> = hostUi("MessageScrollerContent");
export const MessageScrollerItem: UiComponent<ComponentProps<"div"> & { messageId?: string }> = hostUi("MessageScrollerItem");
export const MessageScrollerButton: UiComponent<MessageScrollerButtonProps> = hostUi("MessageScrollerButton");
export interface MessageScrollerScrollOptions {
  behavior?: ScrollBehavior;
  align?: "start" | "center" | "end" | "nearest";
}
export interface MessageScrollerScrollable {
  start: boolean;
  end: boolean;
}
export const useMessageScroller: () => {
  scrollToEnd: (options?: MessageScrollerScrollOptions) => boolean;
  scrollToStart: (options?: MessageScrollerScrollOptions) => boolean;
  scrollToMessage: (messageId: string, options?: MessageScrollerScrollOptions) => boolean;
} = hostUi("useMessageScroller");
export const useMessageScrollerScrollable: () => MessageScrollerScrollable = hostUi("useMessageScrollerScrollable");

export type BubbleVariant = "default" | "secondary" | "muted" | "tinted" | "outline" | "ghost" | "destructive";
export interface BubbleProps extends ComponentProps<"div"> {
  variant?: BubbleVariant | null;
  align?: "start" | "end";
}
export const BubbleGroup: UiComponent<ComponentProps<"div">> = hostUi("BubbleGroup");
export const Bubble: UiComponent<BubbleProps> = hostUi("Bubble");
export const BubbleContent: UiComponent<ComponentProps<"div"> & { asChild?: boolean }> = hostUi("BubbleContent");
export const BubbleReactions: UiComponent<ComponentProps<"div"> & { align?: "start" | "end"; side?: "top" | "bottom" }> = hostUi("BubbleReactions");

export const MessageGroup: UiComponent<ComponentProps<"div">> = hostUi("MessageGroup");
export const Message: UiComponent<ComponentProps<"div"> & { align?: "start" | "end" }> = hostUi("Message");
export const MessageAvatar: UiComponent<ComponentProps<"div">> = hostUi("MessageAvatar");
export const MessageContent: UiComponent<ComponentProps<"div">> = hostUi("MessageContent");
export const MessageHeader: UiComponent<ComponentProps<"div">> = hostUi("MessageHeader");
export const MessageFooter: UiComponent<ComponentProps<"div">> = hostUi("MessageFooter");

export interface VirtualMessageListProps<T> {
  data: readonly T[];
  children(item: T, index: number): ReactElement;
  ref?: Ref<VirtualListHandle>;
  viewportRef?: RefObject<HTMLDivElement | null>;
  viewportProps?: Omit<ComponentProps<"div">, "children" | "ref">;
  contentClassName?: string;
  empty?: ReactNode;
  itemSize?: number;
  shift?: boolean;
  overscan?: number;
  bufferSize?: number;
  startMargin?: number;
  keepMounted?: number[];
  onScroll?: (offset: number) => void;
  onScrollEnd?: () => void;
}
export const VirtualMessageList: <T>(props: VirtualMessageListProps<T>) => ReactNode = hostUi("VirtualMessageList");

export type OrbState = "idle" | "working" | "reasoning" | "searching" | "background" | "retrying" | "compacting" | "waiting" | "using";
export interface OrbProps {
  state?: OrbState;
  size?: number;
  speed?: number;
  paused?: boolean;
  label?: string;
  className?: string;
}
export const Orb: UiComponent<OrbProps> = hostUi("Orb");

export interface ToolHeaderProps {
  /** Localized operation name. */
  label: string;
  /** The operation's focus, such as a `ToolResourceSubject`; omit it when there is none. */
  subject?: ReactNode;
  /** Muted details such as a path or query; ellipsized as the width shrinks. */
  summary?: ReactNode;
  /** Short trailing facts such as counts; stays visible. */
  meta?: ReactNode;
}
export const ToolHeader: UiComponent<ToolHeaderProps> = hostUi("ToolHeader");

export interface ToolResourceSubjectProps {
  /** The resource recorded with the call, from `invocation.resource`. */
  resource: NonNullable<ToolInvocationInfo["resource"]>;
}
export const ToolResourceSubject: UiComponent<ToolResourceSubjectProps> = hostUi("ToolResourceSubject");
export const useToolResourceSubject: (resource: AnyToolRenderProps["invocation"]["resource"]) => ReactNode = hostUi("useToolResourceSubject");
export const useToolResourceTypeSubject: (kind: string | undefined) => ReactNode = hostUi("useToolResourceTypeSubject");
export const DefaultToolHeader: UiComponent<{ props: Pick<AnyToolRenderProps, "name" | "invocation">; label?: UiText }> = hostUi("DefaultToolHeader");
export const DefaultToolBody: UiComponent<Pick<AnyToolRenderProps, "result">> = hostUi("DefaultToolBody");
export const hasDefaultToolBody: (result: AnyToolRenderProps["result"]) => boolean = hostUi("hasDefaultToolBody");

export interface ToolDetailsSwitcherItem {
  value: string;
  label: string;
  text: string | readonly string[];
  render?(): ReactNode;
}
export const ToolDetailsSwitcher: UiComponent<{ items: readonly ToolDetailsSwitcherItem[]; stateKey?: string | null }> = hostUi("ToolDetailsSwitcher");

export interface ToolScrollAreaProps {
  children: ReactNode;
  /** Localized accessible name for the scrolling region. */
  label?: string;
  className?: string;
  contentClassName?: string;
  viewportProps?: ComponentProps<"div">;
}
export const ToolScrollArea: UiComponent<ToolScrollAreaProps> = hostUi("ToolScrollArea");

export type ToolOutcomeKind = ToolCompletion["kind"];
export const isToolError: (kind: ToolOutcomeKind) => kind is "failed" | "rejected" = hostUi("isToolError");
export const toolOutcomeLabels: Record<ToolOutcomeKind, UiText> = hostUi("toolOutcomeLabels");
export const toolOutcomeTone: (kind: ToolOutcomeKind) => StatusTone = hostUi("toolOutcomeTone");
export const ToolOutcomeNotice: UiComponent<{ result: ToolResult | null }> = hostUi("ToolOutcomeNotice");

export interface DiffProps {
  /** Unified diff text of one file, with `---`/`+++` headers and `@@` hunks. */
  diff: string;
  /** Wrap long lines instead of scrolling horizontally. Defaults to true. */
  wrap?: boolean;
  /** Emphasize changed words within changed lines, in addition to marking the lines themselves. Defaults to "none". */
  highlightChanges?: "none" | "word";
  /** Infer syntax highlighting from the filename, or render hunk contents as plain text. Defaults to "auto". */
  syntax?: "auto" | "plain";
  /** Show old and new line numbers; defaults to true. Turn them off when the hunk positions are not real file positions. */
  lineNumbers?: boolean;
  /** Optional lazy loader for complete before/after text, enabling interactive expansion of unchanged context lines. */
  loadContext?: () => Promise<{ before: string | null; after: string } | null>;
}
export const Diff: UiComponent<DiffProps> = hostUi("Diff");

export interface CodeRowsProps {
  rows: readonly { line: number; content: string }[];
  filename?: string;
  dimmed?: readonly number[];
  overflow?: "wrap" | "scroll";
}
export const CodeRows: UiComponent<CodeRowsProps> = hostUi("CodeRows");

export interface CodeTextProps {
  contents: string;
  language: string;
  lineNumbers?: boolean;
  overflow?: "wrap" | "scroll";
  themeType?: "system" | "light" | "dark";
}
export const CodeText: UiComponent<CodeTextProps> = hostUi("CodeText");

export interface CodeSectionRow { line: number; content: string; match?: boolean }
export interface CodeSection { rows: readonly CodeSectionRow[] }
export interface CodeSectionsProps {
  sections: readonly CodeSection[];
  filename?: string;
  overflow?: "wrap" | "scroll";
  className?: string;
}
export const CodeSections: UiComponent<CodeSectionsProps> = hostUi("CodeSections");
export const prepareCodeView: () => Promise<void> = hostUi("prepareCodeView");
export interface CodeViewTheme {
  textmate?: {
    settings: readonly { scope?: string | readonly string[]; settings: { foreground?: string } }[];
  };
}
export const resolveCodeViewThemes: () => Promise<readonly CodeViewTheme[]> = hostUi("resolveCodeViewThemes");

export const JsonView: UiComponent<{ value: unknown; className?: string; scrollable?: boolean }> = hostUi("JsonView");

export interface MarkdownDocumentImages {
  load(url: string): Promise<string>;
}
export const MarkdownDocumentImagesProvider: Provider<MarkdownDocumentImages | null> = hostUi("MarkdownDocumentImagesProvider");
/** A fence can finish while the surrounding Markdown is still streaming. */
export type MarkdownCodeBlockProps = {
  readonly language: string;
  /** Presentation for image export. Mark asynchronous content with data-render-pending until ready. */
  readonly document: boolean;
} & (
  | { readonly status: "streaming" }
  | {
    /** A real closing fence completed the block, or input ended without one. */
    readonly status: "complete" | "incomplete";
    readonly code: string;
    /** Standard source view, including copy and wrap controls outside document mode. */
    readonly source: ReactNode;
  }
);
export type MarkdownCodeBlockRenderer = ComponentType<MarkdownCodeBlockProps>;
export type MarkdownCodeBlocks = Readonly<Record<string, MarkdownCodeBlockRenderer>>;
export const MarkdownCodeBlocksProvider: Provider<MarkdownCodeBlocks | null> = hostUi("MarkdownCodeBlocksProvider");
export const Markdown: UiComponent<{ children: string; streaming?: boolean; document?: boolean }> = hostUi("Markdown");
/** Static Markdown with web links, local fragments and web images, without workbench references or custom blocks. */
export const StandardMarkdown: UiComponent<{ children: string }> = hostUi("StandardMarkdown");

export type ReferenceKind = "skill" | "resource" | "model" | "agent" | "session";
/** Non-archived workspace sessions available to user-facing reference pickers. */
export interface ReferenceSession {
  readonly id: string;
  readonly title: string;
  readonly folderName: string | null;
}
export const useReferenceSessions: () => readonly ReferenceSession[] = hostUi("useReferenceSessions");
export type ReferenceAppearance = "chip" | "link" | "source";
export interface ReferenceOpenOptions { readonly focus?: boolean }
export interface ReferenceSkills {
  Card: ComponentType<{ name: string; path: string | undefined }>;
  open(name: string, path: string | undefined, origin: HTMLElement, options?: ReferenceOpenOptions): Promise<unknown>;
}
export interface ReferenceAgents {
  Card: ComponentType<{ sessionId: string; name: string }>;
  open(sessionId: string, name: string, origin: HTMLElement, options?: ReferenceOpenOptions): Promise<unknown>;
}
export const referenceKind: (href: string) => ReferenceKind | null = hostUi("referenceKind");
export const ReferenceSkillsProvider: Provider<ReferenceSkills | null> = hostUi("ReferenceSkillsProvider");
export const ReferenceAgentsProvider: Provider<ReferenceAgents | null> = hostUi("ReferenceAgentsProvider");
export const ReferenceChip: UiComponent<{
  href: string;
  sessionId?: string;
  children: ReactNode;
  openable?: boolean;
  selected?: boolean;
  onRemove?(): void;
  appearance?: ReferenceAppearance;
}> = hostUi("ReferenceChip");
export const ReferenceCard: UiComponent<{
  icon: ReactNode;
  title: string;
  missing?: boolean;
  loading?: boolean;
  error?: UiText | null;
  description?: ReactNode;
  details?: readonly (string | null | undefined)[];
  children?: ReactNode;
}> = hostUi("ReferenceCard");
export const ResourceSource: UiComponent<{ resource: ResourceRef }> = hostUi("ResourceSource");

export const useResourceLocationActions: (
  resource: Pick<ResourceRef, "sessionId" | "id">,
  location: string,
  enabled?: boolean,
  fragment?: string,
) => {
  actions: readonly RendererResourceLocationAction[];
  loading: boolean;
  error: UiText | null;
  pending: string | null;
  run: (action: RendererResourceLocationAction, origin?: HTMLElement | null) => Promise<void>;
} = hostUi("useResourceLocationActions");
export const ResourceLocationActions: UiComponent<{ resource: ResourceRef; location: string }> = hostUi("ResourceLocationActions");

export interface AttachmentProps extends ComponentProps<"div"> {
  state?: "idle" | "uploading" | "processing" | "error" | "done";
  size?: "default" | "sm" | "xs" | null;
  orientation?: "horizontal" | "vertical" | null;
}
export interface AttachmentMediaProps extends ComponentProps<"div"> {
  variant?: "icon" | "image" | null;
}
export const Attachment: UiComponent<AttachmentProps> = hostUi("Attachment");
export const AttachmentMedia: UiComponent<AttachmentMediaProps> = hostUi("AttachmentMedia");
export const AttachmentContent: UiComponent<ComponentProps<"div">> = hostUi("AttachmentContent");
export const AttachmentTitle: UiComponent<ComponentProps<"div">> = hostUi("AttachmentTitle");
export const AttachmentDescription: UiComponent<ComponentProps<"div">> = hostUi("AttachmentDescription");
export const AttachmentActions: UiComponent<ComponentProps<"div">> = hostUi("AttachmentActions");
export const AttachmentAction: UiComponent<Omit<ButtonProps, "variant" | "size"> & { label?: string }> = hostUi("AttachmentAction");
export const AttachmentTrigger: UiComponent<ComponentProps<"button"> & { asChild?: boolean }> = hostUi("AttachmentTrigger");
export const AttachmentGroup: UiComponent<ComponentProps<"div">> = hostUi("AttachmentGroup");

// ─── Configuration, Usage & Host Domain Widgets ─────────────────────────────

export interface RemoveAction { title: string; description: string; onConfirm: () => void }
export const TextField: UiComponent<{
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; required?: boolean; hint?: string; placeholder?: string;
}> = hostUi("TextField");
export const ChoiceField: UiComponent<{
  label: string; value: string | null; onChange: (value: string | null) => void;
  options: { value: string; label: string; disabled?: boolean }[]; empty?: string; hint?: ReactNode;
}> = hostUi("ChoiceField");
export const OverrideToggleField: UiComponent<{
  label: string; value: boolean | undefined; inherited: boolean; onChange: (value: boolean | undefined) => void; hint?: string;
}> = hostUi("OverrideToggleField");
export const ModifiedNote: UiComponent<{ onRestore: () => void }> = hostUi("ModifiedNote");
export const Editor: UiComponent<{
  title: string; description?: string; form: string; dirty?: boolean; busy: boolean; error: UiText | null;
  disabled?: boolean; saveDisabled?: boolean; remove?: RemoveAction; restore?: () => void; children: ReactNode;
  Panel?: ComponentType<RendererIslandPanelProps>;
}> = hostUi("Editor");
export const EditorSection: UiComponent<{
  title: string; hint?: ReactNode; action?: ReactNode; status?: ReactNode; collapsible?: boolean; defaultOpen?: boolean; children: ReactNode;
}> = hostUi("EditorSection");
export const ReadStatus: UiComponent<{ loaded: boolean; error: UiText | null; onRetry(): void }> = hostUi("ReadStatus");
export const ConfigurationChoice: UiComponent<{
  icon: ReactNode; label: string; value: string; selected: string; disabled?: boolean;
  options: { value: string; label: string }[]; onSelect: (value: string) => void;
}> = hostUi("ConfigurationChoice");

export type QuotaPace =
  | { kind: "depleting"; expectedRemaining: number; depletesAt: number }
  | { kind: "remaining"; expectedRemaining: number; projectedRemaining: number };
export const quotaPace: (item: QuotaItem, now: number, observedAt?: number | null) => QuotaPace | null = hostUi("quotaPace");
export const formatQuotaCountdown: (now: number, targetAt: number) => string = hostUi("formatQuotaCountdown");
export const usageLevelTones: Record<UsageLevel, { dot: string; text: string; track: string; bar: string }> = hostUi("usageLevelTones");
export interface QuotaBarProps {
  item: QuotaItem;
  pace?: QuotaPace | null;
  className?: string;
  "aria-label"?: string;
  "aria-valuetext"?: string;
  "aria-hidden"?: boolean;
}
export const QuotaBar: UiComponent<QuotaBarProps> = hostUi("QuotaBar");
export const QuotaPaceText: UiComponent<{ pace: QuotaPace | null | undefined; now: number; className?: string }> = hostUi("QuotaPaceText");
export const UsageReadingStatus: UiComponent<{ state?: ProviderUsageState; timestampsOnly?: boolean }> = hostUi("UsageReadingStatus");

export const phaseTone: Record<ConnectionPhase, StatusTone> = hostUi("phaseTone");
export const useMcpStatus: () => { servers: McpServerState[]; error: UiText | null } = hostUi("useMcpStatus");
export const useMcpTools: (serverId: string, enabled: boolean) => {
  directory: { tools: McpToolSummary[]; instructions?: string } | null | undefined;
  error: UiText | null;
} = hostUi("useMcpTools");

export interface OAuthBrowserActionsProps {
  url?: string | null;
  onCancel(): void;
  disabled?: boolean;
}
export const OAuthBrowserActions: UiComponent<OAuthBrowserActionsProps> = hostUi("OAuthBrowserActions");
export const openAuthorizationBrowser: (url: string) => void = hostUi("openAuthorizationBrowser");

// ─── Shared Localized Host Messages ─────────────────────────────────────────

export const commonMessages: Record<
  | "workbench" | "home" | "back" | "newConversation" | "conversation" | "conversations" | "model" | "sendMessage"
  | "openInApp" | "saveFileAs" | "openWithSystem" | "showInFileManager" | "noLocationActions" | "locationActionFailed"
  | "retry" | "close" | "notifications" | "statusBusy" | "statusUnavailable" | "unavailableBody" | "expand" | "collapse"
  | "zoomIn" | "resetZoom" | "zoomOut" | "fitObjects" | "cancel" | "create" | "agent" | "renderFailedTitle"
  | "renderFailedBody" | "reload" | "runtimeStopped" | "connectionLost" | "remove" | "creating" | "all" | "noMatches"
  | "thinkingTitle" | "loading" | "saved" | "commandPalette" | "commandSearch" | "thinkingOff" | "thinkingMinimal"
  | "thinkingLow" | "thinkingMedium" | "thinkingHigh" | "thinkingXhigh" | "thinkingMax" | "apiKey" | "baseUrl"
  | "scrollToEnd" | "scrollToStart" | "wordWrap" | "removeReference" | "referenceMissing" | "referenceUnavailable",
  UiMessage
> = hostUi("commonMessages");

export const toolsMessages: Record<
  | "toolNoOutput" | "toolOutcomeSucceeded" | "toolOutcomePartial" | "toolOutcomeFailed"
  | "toolOutcomeRejected" | "toolOutcomeCancelled" | "toolOutcomeUnknown",
  UiMessage
> = hostUi("toolsMessages");

export const modelSelectionMessages: Record<
  "agentDefault" | "providerDefault" | "unavailable" | "thinkingUnsupported",
  UiMessage
> = hostUi("modelSelectionMessages");

export const thinkingLabels: Record<ThinkingLevel, UiMessage> = hostUi("thinkingLabels");

export const shellMessages: Record<
  | "summary" | "reset" | "title" | "exec" | "auto" | "selected" | "selectedDescription" | "profiles" | "noProfiles"
  | "installed" | "notInstalled" | "checkFailed" | "refreshAvailability" | "description" | "profile" | "save"
  | "isDefault" | "command" | "id" | "executable" | "args" | "commandArgs" | "env" | "argsPlaceholder"
  | "commandArgsPlaceholder" | "envPlaceholder" | "add" | "remove" | "preset" | "invalid" | "empty" | "noOutputYet"
  | "input" | "output" | "exit" | "signal" | "termination" | "elapsed" | "truncated" | "openLog" | "temporary" | "openFailed",
  UiMessage
> = hostUi("shellMessages");

export const mcpMessages: Record<
  | "summary" | "title" | "settings" | "description" | "servers" | "empty" | "add" | "server" | "actions" | "remove"
  | "removeTitle" | "removeDescription" | "save" | "cancel" | "general" | "connection" | "name" | "serverId"
  | "serverIdPlaceholder" | "enabled" | "disabled" | "transport" | "stdio" | "http" | "command" | "args"
  | "argsPlaceholder" | "cwd" | "cwdPlaceholder" | "url" | "mode" | "eager" | "lazy" | "ttl" | "auth" | "none"
  | "oauth" | "env" | "headers" | "entriesPlaceholder" | "actionFailed" | "required" | "invalidId" | "idTaken"
  | "invalidUrl" | "invalidTtl" | "invalidEntries" | "connect" | "refresh" | "disconnect" | "authorize"
  | "authorizationRemaining" | "authorizeInSettings" | "resetAuth" | "openSettings" | "state" | "tools" | "unindexed"
  | "unindexedHint" | "noTools" | "instructions" | "parameters" | "list" | "search" | "inspect" | "call" | "connectTool"
  | "serverCount" | "matchCount" | "parameterCount" | "fileCount" | "page" | "noMatches" | "unindexedServers"
  | "noParameters" | "arguments" | "output" | "structured" | "noContent",
  UiMessage
> = hostUi("mcpMessages");

export const oauthMessages: Record<"reopen" | "desktopOnly", UiMessage> = hostUi("oauthMessages");
