import { agentAttachmentProjection } from "./agent/attachments.ts";
import { createReactorModule } from "./reactor/runtime.ts";
import { AgentRequests } from "./agent/request-scope.ts";
import { createRequestAssembly } from "./agent/preparation.ts";
import { z } from "zod";
import { definePlugin, defineAgentInstructions, defineAgentSkills, implementCall } from "@asterism-app/sdk/runtime";
import { builtin, CreateAgent, agentCreateSchema, CreateReactor, reactorCreateSchema } from "@asterism-app/builtin-api/contracts";
import { captureAgentContextTransforms, defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { createAgentModule } from "./agent/runtime.ts";
import { createFilesystemModule, directoryContext, directorySkills } from "./filesystem/runtime.ts";
import { CreateDirectory } from "./filesystem/contract.ts";
import { createManualModule } from "./manual/runtime.ts";
import { CreateManual } from "./manual/contract.ts";
import notes from "./notes/runtime.ts";
import todo, { todoCreation } from "./todo/runtime.ts";
import room, { roomCreation } from "./room/runtime.ts";
import board, { boardCreation } from "./board/runtime.ts";
import { BuiltinSettings } from "./settings/contract.ts";
import { createNamingModule } from "./naming/runtime.ts";
import questions from "./questions/runtime.ts";
import resourceOperations from "./resources/runtime.ts";
import { CreateNote } from "./notes/contract.ts";
import providers from "./providers/runtime.ts";
import models from "./models/runtime.ts";
import { createShellModule } from "./shell/runtime.ts";
import { createTerminalModule } from "./terminal/runtime.ts";
import { CreateTerminal } from "./terminal/contract.ts";
import mcp from "./mcp/runtime.ts";
import { CreateMcpHost } from "./mcp/contract.ts";
import web from "./web/runtime.ts";
import { CreateWeb } from "./web/contract.ts";
import { SkillCatalog } from "./skills/catalog.ts";
import { createSkillsModule } from "./skills/runtime.ts";
import messaging, { messagingCreations } from "./messaging/runtime.ts";
import mesh from "./mesh/runtime.ts";
import { CreateMesh } from "./mesh/contract.ts";
import { environment } from "./agent/system-prompt.ts";
import { UpdateParadigmConfiguration } from "./configuration/contract.ts";
import { resolveParadigmConfiguration } from "./configuration/state.ts";
import { assertModelSelectableAgent, builtinConfiguration, updateParadigmConfiguration } from "./configuration/runtime.ts";
import { createSubagentPoolModule } from "./subagents/runtime.ts";
import { CreateSubagentPool, createPoolSchema } from "./subagents/contract.ts";
import schedules from "./schedules/runtime.ts";
import { CreateAlarm, CreateTimer } from "./schedules/contract.ts";
import sessions from "./sessions/runtime.ts";
import { CreateSessionManager } from "./sessions/contract.ts";
import browser, { browserCreation } from "./browser/runtime.ts";

/** Composes only plugin business logic; the application owns loading, host services, and external plugin dependencies. */
export default definePlugin({ namespace: builtin,
    setup(plugin) {
      const application = plugin.application;
      const settings = plugin.config(BuiltinSettings);
      const skills = new SkillCatalog(plugin.agentCatalog);
      const agents = {
        requests: new AgentRequests(), projectAttachments: agentAttachmentProjection(plugin), prepareRequest: createRequestAssembly(plugin, skills),
        transforms: () => captureAgentContextTransforms(plugin), userAgent: application.userAgent,
        usage: plugin.languageModelProviderUsage, execution: plugin.execution, models: plugin.languageModels,
      };
      return {
        calls: [
          implementCall(UpdateParadigmConfiguration, async input => {
            settings.update(current => ({ ...current, paradigm: updateParadigmConfiguration(current.paradigm, input) }));
            return { snapshot: resolveParadigmConfiguration(settings.get().paradigm), savedId: input.type === "agent.save" || input.type === "role.save" ? input.value.id : null };
          })],
        modules: [defineAgentInstructions([{ id: "environment", text: environment(application.name).text }]),
        defineAgentSkills([{ id: "builtin", path: "skills" }]),
        providers, models, createAgentModule(agents), createReactorModule(agents), createSkillsModule(skills), createFilesystemModule(plugin.shell), directoryContext, directorySkills, createNamingModule(application.userAgent), notes, questions,
        resourceOperations, mcp, web, browser, mesh, todo, room, board, schedules, sessions, messaging, createSubagentPoolModule(agents),
        createManualModule(() => plugin.manual.sources(), application.name), createShellModule(), createTerminalModule(),
        defineAgentCreation({ id: CreateWeb.id, creation: CreateWeb,
          description: "Create a Web resource to search for sources and retrieve content from URLs.",
          guidelines: [] }),
        browserCreation,
        defineAgentCreation({ id: CreateTerminal.id, creation: CreateTerminal,
          description: "Create a persistent terminal for long-running tasks (such as dev servers or watchers), interactive programs, stateful shell sessions, or a chosen shell profile. Its shell, running processes, and screen remain alive across tool calls, turns, and while viewing other sessions.",
          guidelines: ["The terminal runs as the current OS user and is shared by the user and linked Agents. Input, screen observation, and waiting for the shell are separate resource tools.",
            "Set cwd and profile when creating a terminal for a specific workspace or shell environment instead of reusing an unrelated session.",
            "Removing the resource ends its shell and child processes. Application restart retains the resource configuration."] }),
        defineAgentCreation({ id: CreateMcpHost.id, creation: CreateMcpHost,
          description: "Create an MCP Host for browsing, searching, and calling tools from the application's configured MCP servers.",
          guidelines: ["MCP Hosts share the application's configured MCP servers and their enabled state.",
            "A server awaiting OAuth completes its connection after the user authorizes it in MCP settings."] }),
        defineAgentCreation({ id: CreateSubagentPool.id, creation: CreateSubagentPool,
          description: "Create a shared Subagent Pool for independent asynchronous tasks using Agent roles.",
          inputSchema: createPoolSchema.extend({ resources: z.array(z.string()).optional()
            .describe("IDs from your current links to supply to the new Pool. Defaults to an empty list.") }),
          toInput: ({ resources: _resources, ...input }) => input,
          toOptions: ({ resources }) => ({ resources }),
          guidelines: ["Each listed resource becomes an input to the Pool. Omitting resources creates a Pool with no inputs, even when you have linked resources."] }),
        defineAgentCreation({ id: CreateNote.id, creation: CreateNote,
          description: "Create a note with a title and optional initial text.",
          guidelines: ["Notes store their current text."] }),
        defineAgentCreation({ id: CreateManual.id, creation: CreateManual,
          description: "Open the Asterism manual for software use and plugin development. Provides list, find, grep, and read over application guides, public package examples, and documentation exposed by loaded plugins.",
          guidelines: [] }),
        defineAgentCreation({ id: CreateSessionManager.id, creation: CreateSessionManager,
          description: "Open a Session Manager to inspect current and workspace session states, browse and search read-only history across active, sleeping, and archived sessions, and update explicit state (completed, keepAwake, folder, archive, restore) for other sessions.",
          guidelines: ["Reading sleeping or archived sessions never wakes them. The current session is write-protected."] }),
        roomCreation,
        boardCreation,
        defineAgentCreation({ id: CreateMesh.id, creation: CreateMesh,
          description: "Create a Mesh resource without a selected channel. Once connected, Mesh provides list, send, peek, mesh_get_profile, and mesh_set_profile for its channel across sessions.",
          guidelines: ["The Mesh card selects its channel. Access to Mesh tools is independent of publication. Only Agents can publish membership or manage a profile."] }),
        ...messagingCreations,
        defineAgentCreation({ id: CreateTimer.id, creation: CreateTimer,
          description: "Create a stopped Timer with a 30-minute duration, no repeat, and an empty message. Its resource tools read, configure, start, pause, and reset the countdown.",
          inputSchema: z.strictObject({}).describe("Create a Timer with default settings."), toInput: () => ({}) }),
        defineAgentCreation({ id: CreateAlarm.id, creation: CreateAlarm,
          description: "Create a disabled Alarm at 07:30 every day with an empty message. Its resource tools read, configure, enable, and disable the repeating schedule.",
          inputSchema: z.strictObject({}).describe("Create an Alarm with default settings."), toInput: () => ({}) }),
        todoCreation,
        defineAgentCreation({ id: CreateDirectory.id, creation: CreateDirectory,
          description: "Open an existing local directory, or create a new project directory, and link its Directory resource to you.",
          guidelines: [
            "Absolute paths and current-user home shorthand (~ or ~/path) are supported. The stored path is absolute.",
            "existing mode binds an existing directory. new mode creates only the target directory: the parent must exist, and an existing file, directory, or symbolic link produces an error.",
            "inspect_path reports absolute paths, metadata, and optional directory entries independently of resource links. Directory creation uses filesystem state at execution time.",
            "The directory is a real filesystem location shared with other programs. Removing its resource leaves files on disk; a later resource-creation failure can also leave a newly created directory on disk.",
          ] }),
        defineAgentCreation({ id: CreateReactor.id, creation: CreateReactor,
          description: "Create a Reactor that processes each linked event or Agent message in an independent noninteractive run.",
          inputSchema: reactorCreateSchema.extend({
            resources: z.array(z.string().min(1)).optional().describe("Linked resource IDs to give the Reactor access to."),
            expose_self: z.boolean().optional().describe("Expose yourself as a resource to the Reactor. Defaults to false."),
          }).describe("Reactor role, optional model settings, concurrency and initial links."),
          toInput: ({ resources: _resources, expose_self: _exposeSelf, ...input }) => {
            assertModelSelectableAgent(builtinConfiguration(plugin).agents, input.selection.agent);
            return input;
          },
          toOptions: ({ resources, expose_self }) => ({ resources, exposeSelf: expose_self }),
          guidelines: [
            "list_agent returns selectable roles. Up to four runs execute concurrently by default. A limit of one processes inputs serially.",
            "A Reactor receives events when exposed to their sources. Linking sources to it grants tool access separately.",
          ] }),
        defineAgentCreation({ id: CreateAgent.id, creation: CreateAgent,
          description: "Create an Agent with a selected agent configuration, optional model/thinking overrides, and initial resource links.",
          inputSchema: agentCreateSchema.extend({
            resources: z.array(z.string().min(1)).optional()
              .describe("IDs of resources to link to the new Agent, drawn from your current request's linked resources. Defaults to an empty list."),
            expose_self: z.boolean().optional()
              .describe("Link yourself to the new Agent as a resource it can use. Your identity is supplied by the host. Defaults to false."),
          }).describe("Agent configuration selection, optional title, and initial resource links."),
          toInput: ({ resources: _resources, expose_self: _exposeSelf, ...input }) => {
            assertModelSelectableAgent(builtinConfiguration(plugin).agents, input.selection.agent);
            return input;
          },
          toOptions: ({ resources, expose_self }) => ({ resources, exposeSelf: expose_self }),
          guidelines: [
            "list_agent returns configurations available for assistant creation and delegation, with their purposes. Availability is checked when choosing the configuration; existing Agents keep their selection. Missing and unavailable configurations return the same selection error.",
            "resource_list returns your linked resource IDs.",
            "Creation and all initial links are committed together.",
          ] }),
      ] };
    } });
