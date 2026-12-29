import { Hourglass } from "lucide-react";
import { toolRenderer, useI18n, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { WaitHeader } from "../../shared/ToolTiming";
import { AgentWait, type AgentWaitResult } from "./contract";
import { waitMessages as messages } from "../../messages/wait";

type Props = ToolRenderProps<AgentWaitResult, null, { timeout?: number }>;
function Header(props: Props) {
  const i18n = useI18n();
  const data = props.phase === "settled" ? props.result.data : null;
  return <WaitHeader call={props} label={i18n.text(messages.title)} timeoutCode="agent_timeout"
    state={data ? i18n.formatMessage(messages.state, { state: data.executionState }) : undefined} />;
}
export const waitToolRenderer = toolRenderer(AgentWait, {
  label: messages.title, icon: <Hourglass size={14} />,
  input: { headerRenderer: Header }, execution: { headerRenderer: Header }, result: { headerRenderer: Header },
});
