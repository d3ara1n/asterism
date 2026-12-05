import { recordRenderer, type RendererModule } from "@asterism-app/sdk/renderer";
import { withValues, SessionTitleAssigned, ResourceCreated, ResourceRenamed, ResourceRemoved, ResourceAttached, ResourceDetached, defineRecord } from "@asterism-app/sdk/contracts";
import { Link, Unlink, Plus, Minus, PenLine } from "lucide-react";
import { z } from "zod";

import { historyMessages } from "../../messages/history";

/** Display support for a legacy record with no current writer or resource-state effect. */
const ObjectAdded = defineRecord("object_added", { schema: z.object({ id: z.string() }) });

/** History views for host workbench events; use the same registry as plugin records. */
export const workbenchRecordViews: RendererModule = {
  resources: [], cards: [], tools: [],
  records: [
    recordRenderer(SessionTitleAssigned, {
      icon: <PenLine className="size-4" />, preview: "omit",
      title: () => historyMessages.eventSessionRenamed,
      detail: data => data.title,
    }),
    recordRenderer(ResourceCreated, {
      icon: <Plus className="size-4" />, preview: "omit",
      title: (data, ctx) => withValues(historyMessages.eventCreated, { kind: ctx.text(ctx.resourceLabel(data.type)) }),
      detail: (data, ctx) => ctx.resourceTitle(data.id),
    }),
    recordRenderer(ResourceRenamed, {
      icon: <PenLine className="size-4" />, preview: "omit",
      title: () => historyMessages.eventRenamed,
      detail: data => data.title,
    }),
    recordRenderer(ObjectAdded, {
      icon: <Plus className="size-4" />, preview: "omit",
      title: () => historyMessages.eventAdded,
      detail: (data, ctx) => ctx.resourceTitle(data.id),
    }),
    recordRenderer(ResourceRemoved, {
      icon: <Minus className="size-4" />, preview: "omit",
      title: () => historyMessages.eventRemoved,
      detail: (data, ctx) => ctx.resourceTitle(data.id),
    }),
    recordRenderer(ResourceAttached, {
      icon: <Link className="size-4" />, preview: "omit",
      title: () => historyMessages.eventLinked,
      detail: (data, ctx) => `${ctx.resourceTitle(data.id)} → ${ctx.resourceTitle(data.receiverId)}`,
    }),
    recordRenderer(ResourceDetached, {
      icon: <Unlink className="size-4" />, preview: "omit",
      title: () => historyMessages.eventDetached,
      detail: (data, ctx) => `${ctx.resourceTitle(data.id)} → ${ctx.resourceTitle(data.receiverId)}`,
    }),
  ],
};
