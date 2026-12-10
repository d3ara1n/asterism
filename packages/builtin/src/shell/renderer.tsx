import { TooltipHint, ToolHeader, ToolScrollArea, StatusIcon, Item, ItemContent, ItemDescription, ItemGroup, ItemTitle, shellMessages as messages, cn } from "@asterism-app/sdk/ui";
import { TerminalSquare } from "lucide-react";
import { toolRenderer, useI18n, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { resourceMessages } from "../messages/resources";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { ShellProfileListResult } from "./contract";
import type { ShellProfileList } from "@asterism-app/sdk/contracts";
import shared from "../shared/shared.module.css";
import styles from "./shell.module.css";

type Props = ToolRenderProps<ShellProfileList>;

function Header({ result }: Props) {
  const i18n = useI18n();
  const data = result?.data;
  const selected = data?.selected === "auto" ? i18n.text(messages.auto)
    : data?.selected;
  return <ToolHeader label={i18n.text(messages.profiles)}
    meta={selected && `${i18n.text(messages.selected)}: ${selected}`} />;
}

function Body({ result }: Props) {
  const i18n = useI18n();
  const data = result?.data;
  if (!data) return null;
  if (!data.profiles.length) return <p className="type-caption">{i18n.text(messages.noProfiles)}</p>;
  return <div className={shared.toolStack}><ToolScrollArea className={shared.toolScrollTall}><ItemGroup>{data.profiles.slice(0, TOOL_BODY_LINE_LIMIT).map(profile => <Item key={profile.id} size="sm" className={styles.profileItem}>
    <ItemContent className={shared.minW0}>
      <ItemTitle className={styles.profileTitle}>
        {profile.id}
        {profile.available ? <TooltipHint content={i18n.text(messages.installed)}><span className={styles.statusIndicator}>
          <StatusIcon tone="success" still className={styles.statusIcon} />
          <span className={shared.srOnly}>{i18n.text(messages.installed)}</span>
        </span></TooltipHint> : <span className={shared.srOnly}>{i18n.text(messages.notInstalled)}</span>}
        {profile.id === data.resolvedProfile && <span className={cn("type-caption", styles.defaultLabel)}>{i18n.text(messages.isDefault)}</span>}
      </ItemTitle>
      <ItemDescription className={styles.profileDescription}>
        {profile.id} · {profile.resolvedExecutable ?? profile.executable}
      </ItemDescription>
      {!!profile.args.length && <p className={cn("type-caption", shared.breakAll)}>
        {i18n.text(messages.args)}: <code>{JSON.stringify(profile.args)}</code>
      </p>}
      {!!profile.commandArgs.length && <p className={cn("type-caption", shared.breakAll)}>
        {i18n.text(messages.commandArgs)}: <code>{JSON.stringify(profile.commandArgs)}</code>
      </p>}
    </ItemContent>
  </Item>)}</ItemGroup></ToolScrollArea>
    {data.profiles.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption">
      {i18n.formatMessage(resourceMessages.omitted, { count: data.profiles.length - TOOL_BODY_LINE_LIMIT })}
    </p>}
  </div>;
}

const view = { headerRenderer: Header, bodyRenderer: Body };
export default {
  resources: [], cards: [],
  tools: [toolRenderer(ShellProfileListResult, {
    label: messages.profiles, icon: <TerminalSquare size={14} />,
    input: { headerRenderer: Header }, execution: view, result: view,
  })],
} satisfies RendererModule;
