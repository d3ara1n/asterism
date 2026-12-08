import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Bot, Cpu, Link2, Sparkles } from "lucide-react";
import { LanguageModelCatalog, parseModelExpression, type UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererCalls, useRendererCatalogs, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { ReferenceAgentsProvider, type ReferenceAgents } from "@asterism-app/ui/reference-chip";
import { Badge } from "@asterism-app/ui/ui/badge";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatusBadge, type StatusTone } from "@asterism-app/ui/ui/status";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ReadAgentProfiles, type AgentProfile } from "./data";
import type { AgentExecutionState } from "./state";
import { agentsMessages } from "../messages/agents";

const stateTone: Record<AgentExecutionState, StatusTone> = {
  running: "progress",
  completed: "success",
  incomplete: "warning",
  empty: "neutral",
};

function useModelDisplayName(expression: string | null): string | null {
  const catalogs = useRendererCatalogs();
  if (!expression) return null;
  try {
    const parsed = parseModelExpression(expression);
    if (!parsed) return expression;
    const catalog = catalogs.get(LanguageModelCatalog);
    const found = catalog?.languageModels.find(entry => entry.providerId === parsed.provider && entry.modelId === parsed.model);
    return found?.name ?? expression;
  } catch {
    return expression;
  }
}

function AgentProfileCard({ sessionId, profile }: { sessionId: string; profile: AgentProfile }) {
  const i18n = useI18n();
  const navigation = useRendererResourceNavigation();
  const modelName = useModelDisplayName(profile.model);

  return <div className="flex flex-col overflow-hidden">
    <div className="flex flex-col items-center gap-2 border-b bg-muted/40 px-4 pt-4 pb-3.5 text-center">
      <div className="flex size-11 items-center justify-center rounded-xl border border-folder-amber/30 bg-folder-amber/10 text-folder-amber">
        <Bot className="size-5" aria-hidden />
      </div>
      <div className="flex w-full min-w-0 flex-col items-center gap-1">
        <p className="w-full truncate text-sm font-semibold tracking-tight" translate="no">{profile.title}</p>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {profile.role && <Badge variant="secondary" className="max-w-full font-normal" translate="no">
            <span className="truncate">{profile.role.id}</span>
          </Badge>}
          <StatusBadge tone={stateTone[profile.state]}>
            {i18n.formatMessage(agentsMessages.cardState, { state: profile.state })}
          </StatusBadge>
        </div>
      </div>
    </div>

    <div className="flex flex-col gap-2.5 px-4 py-3">
      {profile.role?.description && (
        <p className="type-caption line-clamp-3 whitespace-pre-wrap text-pretty text-muted-foreground">
          {profile.role.description}
        </p>
      )}
      <dl className="flex flex-col gap-1.5 type-caption">
        {modelName && <div className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">{i18n.text(agentsMessages.cardModel)}</dt>
          <Cpu className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <TooltipHint content={profile.model ?? undefined}>
            <dd className="min-w-0 flex-1 truncate text-foreground" translate="no">{modelName}</dd>
          </TooltipHint>
          {profile.thinking && <Badge variant="outline" className="shrink-0 py-0 text-[10px] font-normal">
            <Sparkles className="size-2.5" aria-hidden />{profile.thinking}
          </Badge>}
        </div>}
        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <dt className="sr-only">{i18n.text(agentsMessages.cardLinks)}</dt>
          <Link2 className="size-3.5 shrink-0" aria-hidden />
          <dd className="truncate">{i18n.formatMessage(agentsMessages.cardLinkedCount, { count: profile.linkedCount })}</dd>
        </div>
      </dl>
    </div>

    <div className="flex items-center gap-1.5 border-t bg-muted/20 px-3 py-1.5">
      <TooltipHint content={profile.id}>
        <p className="type-caption min-w-0 flex-1 truncate font-mono text-muted-foreground" translate="no">{profile.id}</p>
      </TooltipHint>
      <IconButton size="icon-xs" label={i18n.text(agentsMessages.cardOpen)}
        onClick={event => { void navigation.open({ sessionId, id: profile.id }, "", { origin: event.currentTarget }); }}>
        <ArrowUpRight />
      </IconButton>
    </div>
  </div>;
}

/** Vertical calling card(s) shown when hovering an `agent:<name>` reference. */
function AgentCallingCard({ sessionId, name }: { sessionId: string; name: string }) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const [read, setRead] = useState<{ status: "loading" } | { status: "ready"; profiles: AgentProfile[] } | { status: "error"; error: UiText }>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setRead({ status: "loading" });
    calls.invoke(ReadAgentProfiles, { sessionId, name }, { signal: controller.signal }).then(
      profiles => { if (!controller.signal.aborted) setRead({ status: "ready", profiles }); },
      error => { if (!controller.signal.aborted) setRead({ status: "error", error: failureDisplay(error, commonMessages.referenceUnavailable) }); },
    );
    return () => controller.abort();
  }, [calls, sessionId, name]);

  if (read.status === "loading") {
    return <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
      <div className="flex size-10 items-center justify-center rounded-xl border border-folder-amber/30 bg-folder-amber/10 text-folder-amber">
        <Bot className="size-5" aria-hidden />
      </div>
      <p className="type-caption flex items-center gap-1.5 text-muted-foreground">
        <Spinner className="size-3.5" />{i18n.text(commonMessages.loading)}
      </p>
    </div>;
  }

  if (read.status === "error" || read.profiles.length === 0) {
    return <div className="flex flex-col items-center gap-2 px-4 py-5 text-center">
      <div className="flex size-10 items-center justify-center rounded-xl border bg-muted text-muted-foreground">
        <Bot className="size-5" aria-hidden />
      </div>
      <p className="w-full truncate text-sm font-medium text-muted-foreground" translate="no">{name}</p>
      {read.status === "error"
        ? <p className="type-caption text-destructive">{i18n.text(read.error)}</p>
        : <Badge variant="outline">{i18n.text(commonMessages.referenceMissing)}</Badge>}
    </div>;
  }

  if (read.profiles.length === 1) {
    return <AgentProfileCard sessionId={sessionId} profile={read.profiles[0]!} />;
  }

  return <div className="flex flex-col divide-y">
    <div className="bg-muted/30 px-3 py-1.5 text-center">
      <p className="type-caption text-muted-foreground">
        {i18n.formatMessage(agentsMessages.cardMatches, { count: read.profiles.length })}
      </p>
    </div>
    {read.profiles.map(profile => <AgentProfileCard key={profile.id} sessionId={sessionId} profile={profile} />)}
  </div>;
}

export function AgentReferences({ children }: { children: ReactNode }) {
  const calls = useRendererCalls();
  const navigation = useRendererResourceNavigation();
  const value = useMemo<ReferenceAgents>(() => ({
    Card: AgentCallingCard,
    async open(sessionId, name, origin, options) {
      const profiles = await calls.invoke(ReadAgentProfiles, { sessionId, name }, {});
      if (profiles.length === 1) {
        await navigation.open({ sessionId, id: profiles[0]!.id }, "", { origin, focus: options?.focus });
      }
    },
  }), [calls, navigation]);
  return <ReferenceAgentsProvider value={value}>{children}</ReferenceAgentsProvider>;
}
