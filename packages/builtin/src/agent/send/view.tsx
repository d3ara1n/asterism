import { toolRenderer } from "@asterism-app/sdk/renderer";
import { AgentSend, ReactorSend } from "./contract";
import { sendViews } from "../../shared/send-view";

export const sendToolRenderer = toolRenderer(AgentSend, sendViews);
export const reactorSendToolRenderer = toolRenderer(ReactorSend, sendViews);
