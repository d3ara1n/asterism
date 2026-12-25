import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Bot, Cpu, Link2, Sparkles } from "lucide-react";
import { LanguageModelCatalog, parseModelExpression, type UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererCalls, useRendererCatalogs, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { ReferenceAgentsProvider, type ReferenceAgents, Badge, IconButton, Spinner, StatusBadge, type StatusTone, TooltipHint, commonMessages, failureDisplay, cn } from "@asterism-app/sdk/ui";
import { ReadAgentProfiles, type AgentProfile } from "./data";
import type { AgentExecutionState } from "./state";
import { agentsMessages } from "../messages/agents";
import shared from "../shared/shared.module.css";
import styles from "./agent.module.css";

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

  return <div className={styles.profileCard}>
    <div className={styles.profileHeader}>
      <div className={styles.profileAvatar}>
        <Bot size={20} aria-hidden />
      </div>
      <div className={styles.profileIdentity}>
        <p className={styles.profileTitle} translate="no">{profile.title}</p>
        <div className={styles.profileBadges}>
          {profile.role && <Badge variant="secondary" className={styles.profileRoleBadge} translate="no">
            <span className={shared.truncate}>{profile.role.id}</span>
          </Badge>}
          <StatusBadge tone={stateTone[profile.state]}>
            {i18n.formatMessage(agentsMessages.cardState, { state: profile.state })}
          </StatusBadge>
        </div>
      </div>
    </div>

    <div className={styles.profileBody}>
      {profile.role?.description && (
        <p className={cn("type-caption", styles.profileDescription)}>
          {profile.role.description}
        </p>
      )}
      <dl className={cn("type-caption", shared.stackSm)}>
        {modelName && <div className={cn(shared.row, shared.foreground)}>
          <dt className={shared.srOnly}>{i18n.text(agentsMessages.cardModel)}</dt>
          <Cpu size={14} className={shared.shrink} aria-hidden />
          <TooltipHint content={profile.model ?? undefined}>
            <dd className={styles.profileMetaValue} translate="no">{modelName}</dd>
          </TooltipHint>
          {profile.thinking && <Badge variant="outline" className={styles.profileThinkingBadge}>
            <Sparkles size={10} aria-hidden />{profile.thinking}
          </Badge>}
        </div>}
        <div className={cn(shared.row, shared.muted)}>
          <dt className={shared.srOnly}>{i18n.text(agentsMessages.cardLinks)}</dt>
          <Link2 size={14} className={shared.shrink} aria-hidden />
          <dd className={shared.truncate}>{i18n.formatMessage(agentsMessages.cardLinkedCount, { count: profile.linkedCount })}</dd>
        </div>
      </dl>
    </div>

    <div className={styles.profileFooter}>
      <TooltipHint content={profile.id}>
        <p className={cn("type-caption", shared.mono, styles.profileId)} translate="no">{profile.id}</p>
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
    return <div className={styles.profileLoading}>
      <div className={styles.profileAvatarCompact}>
        <Bot size={20} aria-hidden />
      </div>
      <p className={cn("type-caption", styles.profileLoadingLabel)}>
        <Spinner className={styles.profileSpinner} />{i18n.text(commonMessages.loading)}
      </p>
    </div>;
  }

  if (read.status === "error" || read.profiles.length === 0) {
    return <div className={styles.profileEmpty}>
      <div className={styles.profileAvatarMuted}>
        <Bot size={20} aria-hidden />
      </div>
      <p className={styles.profileEmptyName} translate="no">{name}</p>
      {read.status === "error"
        ? <p className={cn("type-caption", shared.destructive)}>{i18n.text(read.error)}</p>
        : <Badge variant="outline">{i18n.text(commonMessages.referenceMissing)}</Badge>}
    </div>;
  }

  if (read.profiles.length === 1) {
    return <AgentProfileCard sessionId={sessionId} profile={read.profiles[0]!} />;
  }

  return <div className={styles.profileList}>
    <div className={styles.profileListHeader}>
      <p className={cn("type-caption", shared.muted)}>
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
