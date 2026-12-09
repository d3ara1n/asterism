/** Desktop OS notification preferences, runtime forwarding payload, and IPC channels. */
import { z } from "zod";
import { defineMessages, pluginNamespace, uiTextSchema } from "@asterism-app/sdk/contracts";
import { coreChannel } from "./core.ts";
import { translationCatalogSchema } from "./language.ts";

export const notificationsGetChannel = coreChannel("notifications.get");
export const notificationsSetChannel = coreChannel("notifications.set");
export const notificationsChangedChannel = coreChannel("notifications.changed");
export const notificationsOpenSessionChannel = coreChannel("notifications.open-session");
export const notificationsConsumeOpenSessionChannel = coreChannel("notifications.consume-open-session");
export const notificationsSessionVisibleChannel = coreChannel("notifications.session-visible");

export const notificationModeSchema = z.enum(["all", "attention", "off"]);
export type NotificationMode = z.infer<typeof notificationModeSchema>;

export const notificationPreferenceSchema = z.strictObject({
  mode: notificationModeSchema,
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;
export const defaultNotificationPreference: NotificationPreference = { mode: "all" };

export const notificationStateSchema = z.strictObject({
  preference: notificationPreferenceSchema,
  supported: z.boolean(),
});
export type NotificationState = z.infer<typeof notificationStateSchema>;

export const visibleSessionSchema = z.string().min(1).nullable();

export const runtimeNoticeSchema = z.strictObject({
  kind: z.literal("notice"),
  sessionId: z.string().min(1),
  sessionTitle: z.string(),
  resourceId: z.string().min(1),
  resourceKind: z.string().min(1),
  title: uiTextSchema,
  noticeKind: z.enum(["attention", "success", "error"]),
  translations: z.array(translationCatalogSchema).optional(),
});
export type RuntimeNotice = z.infer<typeof runtimeNoticeSchema>;

export const notificationStatusMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  error: { id: "resourceStatus.error", defaultMessage: "Error" },
  attention: { id: "resourceStatus.attention", defaultMessage: "Needs your attention" },
  success: { id: "resourceStatus.success", defaultMessage: "Completed" },
}));

export interface NotificationsBridge {
  get(): Promise<NotificationState>;
  set(preference: NotificationPreference): Promise<NotificationState>;
  onChanged(listener: (state: NotificationState) => void): () => void;
  consumeOpenSession(): Promise<string | null>;
  onOpenSession(listener: (sessionId: string) => void): () => void;
  setVisibleSession(sessionId: string | null): void;
}
