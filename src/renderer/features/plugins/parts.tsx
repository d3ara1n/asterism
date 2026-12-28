import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { UiMessage } from "@asterism-app/sdk/contracts";
import type { I18n } from "@asterism-app/sdk/renderer";
import { Button } from "@asterism-app/ui/ui/button";
import type { StatusTone } from "@asterism-app/ui/ui/status";
import { cn } from "@asterism-app/ui/utils";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import type { RendererOutcome } from "../../modules/plugin-outcome";
import { pluginsMessages as messages } from "../../messages/plugins";
import { useI18n } from "../../shared/i18n";
import { host } from "../../host";
import type { PluginChange, PluginCondition, PluginView } from "./model";

export const conditions: Record<PluginCondition, { tone: StatusTone; label: UiMessage }> = {
  running: { tone: "success", label: messages.running },
  interfacePartial: { tone: "warning", label: messages.partial },
  interfaceFailed: { tone: "error", label: messages.frontendFailed },
  failed: { tone: "error", label: messages.failed },
  invalid: { tone: "error", label: messages.invalidPackage },
  disabled: { tone: "neutral", label: messages.disabled },
  notRunning: { tone: "neutral", label: messages.notRunning },
};
export const changes: Record<PluginChange, UiMessage> = {
  add: messages.changeAdd, enable: messages.changeEnable, disable: messages.changeDisable, remove: messages.changeRemove, update: messages.changeUpdate,
};
export const originLabels: Record<PluginEntry["origin"]["kind"], UiMessage> = {
  bundled: messages.bundledSource, path: messages.localSource, npm: messages.npmSource,
};
const stages = { discovery: messages.discoveryStage, build: messages.buildStage, storage: messages.storageStage, import: messages.importStage,
  setup: messages.setupStage, validation: messages.validationStage, dependency: messages.dependencyStage, style: messages.styleStage,
  prepare: messages.prepareStage, module: messages.moduleStage };

/** Startup, package-information, and frontend failures with their stages, one per line. */
export function pluginDiagnostics(view: PluginView, renderers: ReadonlyMap<string, RendererOutcome>, i18n: I18n): string[] {
  const { entry } = view;
  const lines: string[] = [];
  const startup = entry.startup?.diagnostic;
  if (startup) lines.push(i18n.formatMessage(messages.diagnostic, { stage: i18n.text(stages[startup.stage]), message: startup.message }));
  if (entry.metadataError) lines.push(i18n.formatMessage(messages.metadataFailed, { message: entry.metadataError }));
  if (entry.startup?.status === "loaded" && entry.id) for (const diagnostic of renderers.get(entry.id)?.diagnostics ?? []) {
    lines.push(i18n.formatMessage(messages.diagnostic, {
      stage: diagnostic.module === undefined ? i18n.text(stages[diagnostic.stage]) : i18n.formatMessage(messages.moduleNumber, { number: diagnostic.module + 1 }),
      message: diagnostic.message,
    }));
  }
  return lines;
}

/** The version the next startup uses: the managed exact version, or the package's declared version. */
export function selectedVersion(entry: PluginEntry): string | null {
  return entry.origin.kind === "npm" ? entry.origin.version : entry.metadata.version ?? null;
}

const initialTones = [
  "bg-folder-blue/12 text-folder-blue",
  "bg-folder-teal/12 text-folder-teal",
  "bg-folder-violet/12 text-folder-violet",
  "bg-folder-indigo/12 text-folder-indigo",
  "bg-folder-amber/12 text-folder-amber",
  "bg-folder-green/12 text-folder-green",
  "bg-folder-cyan/12 text-folder-cyan",
  "bg-folder-plum/12 text-folder-plum",
] as const;

function hashTone(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return initialTones[Math.abs(hash) % initialTones.length]!;
}

/** Deterministic initial badge when a plugin does not provide an icon or the remote icon fails to load. */
export function PluginInitial({ name, seed = name, className }: { name: string; seed?: string; className?: string }) {
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
  return <span aria-hidden="true" className={cn(
    "flex shrink-0 select-none items-center justify-center font-semibold ring-1 ring-inset ring-foreground/8",
    hashTone(seed),
    className,
  )}>
    {initial}
  </span>;
}

/** Remote or inline package icon with automatic fallback to a deterministic initial tile. */
export function PluginArtwork({ src, name, seed, size = "md", className }: {
  src?: string | null;
  name: string;
  seed?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const frame = size === "lg" ? "size-12 rounded-xl text-lg"
    : size === "sm" ? "size-8 rounded-lg text-sm"
    : "size-10 rounded-lg text-base";
  if (src && !broken) {
    return <span className={cn(frame, "flex shrink-0 items-center justify-center overflow-hidden bg-card p-1 ring-1 ring-inset ring-foreground/8", className)}>
      <img src={src} alt="" draggable={false} onError={() => setBroken(true)} className="size-full object-contain" />
    </span>;
  }
  return <PluginInitial name={name} seed={seed ?? name} className={cn(frame, className)} />;
}

/** The local package icon, or the first letter of the plugin name on a tinted tile. */
export function PluginIcon({ entry, size = "md", className }: { entry: PluginEntry; size?: "md" | "lg"; className?: string }) {
  const i18n = useI18n();
  const name = i18n.text(pluginName(entry));
  return <PluginArtwork src={entry.metadata.icon} name={name} seed={entry.id ?? entry.source}
    size={size === "lg" ? "lg" : "sm"} className={className} />;
}

/** Compact metric cell matching Dashboard's Stat rhythm inside a divided grid. */
export function MetricCell({ label, value, detail, icon, className }: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return <div className={cn("flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5", className)}>
    <span className="type-caption flex items-center gap-1 truncate">
      {icon && <span className="shrink-0 [&_svg]:size-3" aria-hidden="true">{icon}</span>}
      <span className="truncate">{label}</span>
    </span>
    <span className="truncate text-sm font-medium tabular-nums text-foreground">{value}</span>
    {detail && <span className="type-caption truncate">{detail}</span>}
  </div>;
}

/** Inline copyable package identifier chip. */
export function CopyPackageButton({ name }: { name: string }) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(name).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }, () => {});
  };
  return <Button variant="ghost" size="xs" className="h-6 max-w-full gap-1.5 px-1.5 font-mono text-xs font-normal text-muted-foreground hover:text-foreground"
    onClick={copy} aria-label={i18n.formatMessage(messages.copyPackageName, { name })}>
    <span className="truncate" translate="no">{name}</span>
    {copied ? <Check className="size-3 shrink-0 text-success" /> : <Copy className="size-3 shrink-0 opacity-70" />}
  </Button>;
}

/** Format an ISO timestamp as a concise relative age (e.g. "3 days ago") with date fallback. */
export function formatRelativeDate(i18n: I18n, iso: string | null | undefined): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const diffSeconds = Math.round((time - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto" });
  if (abs < 60) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(diffSeconds / 86_400), "day");
  if (abs < 86_400 * 365) return rtf.format(Math.round(diffSeconds / (86_400 * 30)), "month");
  return i18n.formatDate(time, { dateStyle: "medium" });
}

/** Restart through the host; the quit confirmation may cancel, after which the action becomes available again. */
export function useRestart() {
  const [restarting, setRestarting] = useState(false);
  const restart = () => {
    setRestarting(true);
    void host.startup.restart().finally(() => setRestarting(false));
  };
  return { restart, restarting };
}
