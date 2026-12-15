import { coreChannel } from "./core.ts";

export const userFeedbackChannel = coreChannel("user-feedback:send");
export const feedbackTextLimit = 4_000;
export const feedbackEmailLimit = 254;
