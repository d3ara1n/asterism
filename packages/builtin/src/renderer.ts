import { defineRendererPlugin, entryView, type RendererModule } from "@asterism-app/sdk/renderer";
import { ConversationEntry } from "@asterism-app/builtin-api/contracts";
import { builtinSettingsPages } from "./settings/SettingsPage";
import { ConversationEntryBody, prepareHomeEntry } from "./home/Entry";
import { sessionCommands } from "./naming/commands";

import reactor from "./reactor/renderer";
import agent from "./agent/renderer";
import { islandSummaryRenderer } from "./agent/island-summary-renderer";
import filesystem from "./filesystem/renderer";
import manual from "./manual/renderer";
import mcp from "./mcp/renderer";
import mesh from "./mesh/renderer";
import models from "./models/renderer";
import naming from "./naming/renderer";
import notes from "./notes/renderer";
import questions from "./questions/renderer";
import resources from "./resources/renderer";
import shell from "./shell/renderer";
import skills from "./skills/renderer";
import terminal from "./terminal/renderer";
import usage from "./usage/renderer";
import messaging from "./messaging/renderer";
import web from "./web/renderer";
import subagents from "./subagents/renderer";
import schedules from "./schedules/renderer";
import todo from "./todo/renderer";
import room from "./room/renderer";
import board from "./board/renderer";
import sessions from "./sessions/renderer";
import browser from "./browser/renderer";

const builtinViews: readonly RendererModule[] = [agent, islandSummaryRenderer, reactor, filesystem, manual, mcp, mesh, models, naming, notes, questions, resources, shell, skills, terminal, usage, web, browser, subagents, messaging, schedules, todo, room, board, sessions];
export default defineRendererPlugin({
  modules: builtinViews, settings: builtinSettingsPages, prepare: prepareHomeEntry,
  commands: [sessionCommands],
  entries: [entryView(ConversationEntry, { Body: ConversationEntryBody })],
});

export { createMessageDraft, type MessageDraft } from "./agent/conversation/draft";
export { AttachFiles, DraftFiles, DraftFileError, fileInputEvents } from "./agent/conversation/Files";
export { ModelChoices } from "./configuration/ModelChoices";
export { SubmissionIdentity } from "./agent/conversation/submission";
