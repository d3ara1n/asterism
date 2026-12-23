import { ArrowRightLeft, List, Network, UserRound, UserRoundPen } from "lucide-react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { cardRenderer, creationEntry, recordRenderer, toolRenderer, useI18n, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { ToolHeader, ToolScrollArea, useToolResourceSubject, cn } from "@asterism-app/sdk/ui";
import { MeshHeader, MeshCard } from "./MeshCard";
import { CreateMesh, Mesh, MeshChannelChanged, MeshGetProfile, MeshList, MeshPeek, MeshSend, MeshSetProfile, MeshSwitch, MeshView } from "./contract";
import { meshCard as appearance } from "../shared/card-appearance";
import { meshMessages as messages } from "../messages/mesh";
import { peekViews } from "../shared/peek-view";
import { sendViews } from "../shared/send-view";
import { inputText } from "../shared/tool-preview";
import shared from "../shared/shared.module.css";
import styles from "./mesh.module.css";

type Profile = ReturnType<typeof MeshGetProfile.schema.parse>;
function Publication({ published }: { published?: boolean }) {
  const i18n = useI18n();
  return published === undefined ? null : <p className="type-caption">{i18n.text(published ? messages.published : messages.notPublished)}</p>;
}
function Profiles({ profiles }: { profiles: Profile[] }) {
  const i18n = useI18n();
  if (!profiles.length) return <p className="type-caption">{i18n.text(messages.empty)}</p>;
  return <ToolScrollArea className={shared.toolScrollTall}><ul className={shared.toolStack}>
    {profiles.map(profile => <li key={JSON.stringify([profile.title, profile.id])} className={styles.profileItem}>
      <p className={cn("type-body", styles.wrapText)}>{profile.title}{profile.id ? ` [${profile.id}]` : ""}<span className="type-caption"> · {profile.type}</span></p>
      <Publication published={profile.published} />
      {profile.descriptions.length ? profile.descriptions.map(description => <p key={description} className={cn("type-caption", shared.preWrap)}>{description}</p>)
        : <p className="type-caption">{i18n.text(messages.noDescription)}</p>}
    </li>)}
  </ul></ToolScrollArea>;
}
function ListResult({ result }: ToolRenderProps<ReturnType<typeof MeshList.schema.parse>>) {
  const i18n = useI18n(), data = result?.data;
  if (!data) return null;
  if ("agents" in data) return <Profiles profiles={data.agents} />;
  if (!data.channels.length) return <p className="type-caption">{i18n.text(messages.noChannels)}</p>;
  return <ToolScrollArea className={shared.toolScrollTall}><ul className={shared.toolStack}>
    {data.channels.map(channel => <li key={channel.id} className={shared.minW0}>
      <p className={cn("type-body", styles.wrapText)}>{channel.title}</p>
      <p className={cn("type-caption", shared.breakAll)}>{channel.id}</p>
    </li>)}
  </ul></ToolScrollArea>;
}
function ProfileResult({ result }: ToolRenderProps<Profile>) {
  return result?.data ? <Profiles profiles={[result.data]} /> : null;
}
function ProfileUpdate({ args, result }: ToolRenderProps<ReturnType<typeof MeshSetProfile.schema.parse>>) {
  const description = result?.data?.description ?? inputText(args, "description");
  return description ? <ToolScrollArea>
    <p className={cn("type-body", shared.preWrap)}>{description}</p>
    <Publication published={result?.data?.published} />
  </ToolScrollArea> : null;
}
function ListHeader({ invocation }: ToolRenderProps) {
  return <ToolHeader label={useI18n().text(messages.list)} subject={useToolResourceSubject(invocation.resource)} />;
}

export default {
  resources: [{ kind: Mesh.kind, label: messages.title, icon: <Network size={16} />, card: appearance }],
  cards: [cardRenderer(MeshView, { ...appearance, Body: MeshCard, Header: MeshHeader })],
  creations: [creationEntry(CreateMesh, {
    id: CreateMesh.id, label: messages.title, icon: <Network size={16} />,
    group: "resources", triggers: { menu: { initialInput: {} } },
  })],
  records: [recordRenderer(MeshChannelChanged, {
    icon: <Network size={16} />,
    title: ({ from, to }): UiText => {
      if (to === null) return messages.channelLeft;
      if (from) return messages.channelSwitched;
      return messages.channelJoined;
    },
    detail: ({ from, to }) => {
      if (to === null) return from.title;
      if (from) return `${from.title} → ${to.title}`;
      return to.title;
    },
  })],
  tools: [
    toolRenderer(MeshList, { label: messages.list, icon: <List size={14} />,
      input: { headerRenderer: ListHeader }, result: { headerRenderer: ListHeader, bodyRenderer: ListResult } }),
    toolRenderer(MeshSwitch, { label: messages.switchChannel, icon: <ArrowRightLeft size={14} /> }),
    toolRenderer(MeshGetProfile, { label: messages.getProfile, icon: <UserRound size={14} />, result: { bodyRenderer: ProfileResult } }),
    toolRenderer(MeshSetProfile, { label: messages.setProfile, icon: <UserRoundPen size={14} />,
      input: { bodyRenderer: ProfileUpdate }, result: { bodyRenderer: ProfileUpdate } }),
    toolRenderer(MeshSend, sendViews), toolRenderer(MeshPeek, peekViews),
  ],
} satisfies RendererModule;
