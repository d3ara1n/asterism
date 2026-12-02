import { z } from "zod";
import { coreChannel } from "./core.ts";

export const crashReportsGetChannel = coreChannel("crash-reports:get");
export const crashReportsSetChannel = coreChannel("crash-reports:set");
export const crashReportsArgument = "--asterism-crash-reports";
export const crashReportsStateSchema = z.strictObject({
  enabled: z.boolean(),
  restartRequired: z.boolean(),
  minidumps: z.boolean(),
  minidumpsRestartRequired: z.boolean(),
});
export const crashReportsChangeSchema = z.strictObject({
  setting: z.enum(["enabled", "minidumps"]),
  enabled: z.boolean(),
});
export type CrashReportsState = z.infer<typeof crashReportsStateSchema>;
export type CrashReportsChange = z.infer<typeof crashReportsChangeSchema>;
export interface CrashReportsBridge {
  readonly active: boolean;
  get(): Promise<CrashReportsState>;
  set(change: CrashReportsChange): Promise<CrashReportsState>;
}
