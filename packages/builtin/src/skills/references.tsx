import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen } from "lucide-react";
import { IslandPanel, useI18n, useOptionalRendererObject, useRendererCalls, useRendererIsland, type RendererIsland } from "@asterism-app/sdk/renderer";
import { skillUrl, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import { ReferenceCard, ReferenceChip, ReferenceSkillsProvider, type ReferenceSkills } from "@asterism-app/ui/reference-chip";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ReadSkillFile, SkillList, type SkillEntry } from "./contract";
import { editorMessages } from "../messages/editor";
import { skillsMessages } from "../messages/skills";
import { AgentReferences } from "../agent/references";

const TextViewer = lazy(() => import("../editor/TextViewer"));
const skillIcon = <BookOpen className="text-folder-violet" />;

/** Mounted when the hover card opens, so each hover reads the current catalog. */
function SkillCard({ name, path, receiver }: { name: string; path: string | undefined; receiver?: ResourceRef }) {
  const calls = useRendererCalls();
  const [read, setRead] = useState<{ status: "loading" } | { status: "ready"; skill: SkillEntry | null } | { status: "error"; error: UiText }>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    calls.invoke(SkillList, receiver ? { receiver: { ...receiver } } : {}, { signal: controller.signal }).then(
      skills => { if (!controller.signal.aborted) setRead({ status: "ready", skill: skills.find(skill => skill.name === name) ?? null }); },
      error => { if (!controller.signal.aborted) setRead({ status: "error", error: failureDisplay(error, commonMessages.referenceUnavailable) }); });
    return () => controller.abort();
  }, [calls, name, receiver]);
  const skill = read.status === "ready" ? read.skill : null;
  return <ReferenceCard icon={skillIcon} title={name} loading={read.status === "loading"}
    missing={read.status === "ready" && !skill} error={read.status === "error" ? read.error : null}
    description={skill?.description} details={[path, skill?.source.id]}>
    {skill && <SkillReferenceDetails skill={skill} />}
  </ReferenceCard>;
}

function SkillReferenceDetails({ skill }: { skill: SkillEntry }) {
  const i18n = useI18n();
  const metadata = skill.metadata ? Object.entries(skill.metadata) : [];
  const hasFields = Boolean(skill.license || skill.compatibility || skill["allowed-tools"] || metadata.length);
  if (!skill["disable-model-invocation"] && !hasFields) return null;
  return <div className="mt-1.5 flex flex-col gap-2 border-t pt-2">
    {skill["disable-model-invocation"] && <div className="flex flex-wrap gap-1">
      <Badge variant="secondary" className="font-normal">{i18n.text(skillsMessages.manualOnly)}</Badge>
    </div>}
    {hasFields && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 type-caption">
      {skill.license && <>
        <dt className="text-muted-foreground">{i18n.text(skillsMessages.license)}</dt>
        <dd className="min-w-0 break-words" translate="no">{skill.license}</dd>
      </>}
      {skill.compatibility && <>
        <dt className="text-muted-foreground">{i18n.text(skillsMessages.compatibility)}</dt>
        <dd className="min-w-0 break-words">{skill.compatibility}</dd>
      </>}
      {skill["allowed-tools"] && <>
        <dt className="text-muted-foreground">{i18n.text(skillsMessages.allowedTools)}</dt>
        <dd className="min-w-0 break-all font-mono" translate="no">{skill["allowed-tools"]}</dd>
      </>}
      {metadata.length > 0 && <>
        <dt className="text-muted-foreground">{i18n.text(skillsMessages.metadata)}</dt>
        <dd className="flex min-w-0 flex-col gap-0.5">
          {metadata.map(([key, value]) => <span key={key} className="break-all font-mono" translate="no">{key}: {value}</span>)}
        </dd>
      </>}
    </dl>}
  </div>;
}

function openSkillFile(island: RendererIsland, name: string, path: string | undefined, origin: HTMLElement, receiver?: ResourceRef, focus?: boolean) {
  const file = path ?? "SKILL.md";
  return island.open({ key: `skill:${receiver?.id ?? ""}:${name}:${file}`, label: file, size: "content", origin,
    render: () => <SkillReferences receiver={receiver}><SkillFile name={name} path={file} receiver={receiver} /></SkillReferences> }, { focus });
}

/**
 * Skill reference behavior for Markdown and composer chips below this point: hover cards read the catalog,
 * and opening shows the file in a read-only island owned by the containing island.
 */
export function SkillReferences({ receiver, children }: { receiver?: ResourceRef; children: ReactNode }) {
  const island = useRendererIsland();
  const ambient = useOptionalRendererObject();
  const raw = receiver ?? ambient?.ref;
  const sessionId = raw?.sessionId, id = raw?.id, kind = raw?.kind;
  const scope = useMemo<ResourceRef | undefined>(() => sessionId && id && kind ? { sessionId, id, kind } : undefined, [sessionId, id, kind]);
  const value = useMemo<ReferenceSkills>(() => ({
    Card: ({ name, path }) => <SkillCard name={name} path={path} receiver={scope} />,
    open: (name, path, origin, options) => openSkillFile(island, name, path, origin, scope, options?.focus),
  }), [island, scope]);
  return <ReferenceSkillsProvider value={value}><AgentReferences>{children}</AgentReferences></ReferenceSkillsProvider>;
}

function SkillFile({ name, path, receiver }: { name: string; path: string; receiver?: ResourceRef }) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    calls.invoke(ReadSkillFile, { name, path, ...(receiver ? { receiver: { ...receiver } } : {}) }, { signal: controller.signal }).then(
      file => { if (!controller.signal.aborted) setText(file.text); },
      failure => { if (!controller.signal.aborted) setError(failureDisplay(failure, editorMessages.readFailed)); });
    return () => controller.abort();
  }, [calls, name, path, receiver]);
  const source = <ReferenceChip href={skillUrl(name)} appearance="source">{name}</ReferenceChip>;
  const loading = <IslandPanel title={path} source={source}><p className="type-caption flex items-center gap-2" role="status">
    <Spinner />{i18n.text(commonMessages.loading)}</p></IslandPanel>;
  if (error) return <IslandPanel title={path} source={source}>
    <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>
  </IslandPanel>;
  return text === null ? loading : <Suspense fallback={loading}><TextViewer path={path} text={text} source={source} /></Suspense>;
}
