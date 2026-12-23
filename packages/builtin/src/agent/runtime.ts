import { basename, resolve } from "node:path";
import { nanoid } from "nanoid";
import { agentCard } from "../shared/card-appearance.ts";
import { CreateDirectory, Directory } from "../filesystem/contract.ts";
import { resolveLocalPath } from "../filesystem/local-path.ts";
import { McpHost } from "../mcp/contract.ts";
import { SubagentPool } from "../subagents/contract.ts";
import { CreateTerminal } from "../terminal/contract.ts";
import { WebResource } from "../web/contract.ts";
import { createWorkProjection } from "./work-projection.ts";
import { AgentView, AgentSelection, AgentDrafts, PredictAgentInput, SummarizeIslandReply, ReadAgentProfiles, AttachAgentDirectories, type AgentProfile } from "./data.ts";
import { defineModule, implementResource, implementCreation, implementAction, implementCall, implementEntry, implementHeadlessCommand, PluginApiError, type ObjectReader, type ResourceRef } from "@asterism-app/sdk/runtime";
import { agentCreations, registerAgentServices, type AgentServices } from "@asterism-app/builtin-api/runtime";
import {
  AgentContextProjection, Agent, CreateAgent, SubmitAgentInput, ContinueAgent, ConfigureAgent, CancelAgent, ConversationEntry, RunConversationCommand, inputSummary,
  AgentInputMessage, AgentInputAccepted, AgentTurnEnded, Execution, ToolExecution, ContextCheckpoint, ContextPruning, decodeExecution,
  type AgentTurnEndReason, type SubmitAgentInputData,
} from "@asterism-app/builtin-api/contracts";
import { createSelection, selectionOf } from "./selection.ts";
import { generateAgentName } from "./name.ts";
import type { AgentRuntime } from "./agent.ts";
import { createAgentController } from "./controller.ts";
import { createAgentStateTool } from "./self-state/runtime.ts";
import { createContextRecallTool } from "./context-recall.ts";
import { createUpdateStepsTool } from "./steps/runtime.ts";
import { CompactAgentConversation } from "./compaction-contract.ts";
import { commandMessages } from "../messages/command.ts";
import { createAdmission } from "./admission.ts";
import { projectAgentTurnState } from "./state-projection.ts";
import type { AgentTurnState } from "./state.ts";
import { createPeekChannel, createPeekClient, createPeekTool } from "./peek/service.ts";
import { createAgentFeedback } from "./feedback-state.ts";
import { SaveAgentDraft, SetAgentDraftMode, ExchangeAgentDraft, DiscardAgentDraft, MoveAgentDraft } from "./drafts-contract.ts";
import { saveDraft, setDraftMode, exchangeDraft, discardDraft, moveDraft } from "./drafts.ts";
import { createSendTool } from "./send/runtime.ts";
import { createWaitTool } from "./wait/runtime.ts";
import { BuiltinSettings } from "../settings/contract.ts";
import { builtinConfiguration, resolveRoleTarget } from "../configuration/runtime.ts";
import { createShareImageCall } from "./share-image-runtime.ts";

/** The resource entry point only assembles domain modules and contributions; business modules do not depend on the full plugin context. */
export function createAgentModule(runtime: AgentRuntime) {
  return defineModule(plugin => {
    const projectMessages = createWorkProjection(plugin);
    const { prepareRequest, requests, usage, userAgent } = runtime;
    const systemPrompt = (agent: Parameters<typeof prepareRequest.estimate>[0]) => prepareRequest.estimate(agent).system;
    const selection = createSelection({ agents: () => builtinConfiguration(plugin).agents, roles: () => builtinConfiguration(plugin).roles });
    const utility = { models: plugin.languageModels, userAgent, usage,
      utility: () => resolveRoleTarget(builtinConfiguration(plugin).roles, "utility") };
    const feedback = createAgentFeedback();
    plugin.lifetime.defer(feedback.clear);
    const agentObject = (ref: ResourceRef) => {
      if (ref.kind !== Agent.kind) throw new PluginApiError("invalid_argument", "The target is not an Agent.");
      const object = plugin.object(ref.sessionId, Agent, ref.id);
      if (!object.snapshot()) throw new PluginApiError("not_found", "The Agent is unavailable on its current session path.");
      return object;
    };
    const controller = createAgentController({ ...runtime, selection, tasks: plugin.tasks, requestObject: agentObject, feedback });
    const admission = createAdmission({ selection, models: plugin.languageModels, running: controller.running, systemPrompt, projectMessages });
    const peekAgent = (ref: ResourceRef) => createPeekClient(utility, () => agentObject(ref), plugin.lifetime.signal);
    const agents: AgentServices = {
      current: caller => requests.current(caller),
      get defaultAgentId() { return plugin.config(BuiltinSettings).get().paradigm.defaultAgentId; },
      describe: ref => ({ type: selectionOf(agentObject(ref)).selection.agent }),
      peek: peekAgent,
    };
    registerAgentServices(plugin, agents);
    // Draft and configuration updates reuse the current path's turn state; rederive it only when the history position changes.
    const turns = new Map<string, { nodeId: string | null; state: AgentTurnState }>();
    const executionStateOf = (object: ObjectReader): AgentProfile["state"] => {
      if (controller.running(object)) return "running";
      const history = object.session.snapshot();
      let turn = turns.get(object.ref.id);
      if (!turn || turn.nodeId !== history.position.nodeId) {
        turn = { nodeId: history.position.nodeId, state: projectAgentTurnState(history, object.ref.id) };
        turns.set(object.ref.id, turn);
      }
      return turn.state;
    };
    const profileOf = (object: ObjectReader): AgentProfile => {
      const history = object.session.snapshot();
      const snapshot = object.snapshot();
      const configured = object.get(AgentSelection)?.selection ?? null;
      const agentConfig = configured ? builtinConfiguration(plugin).agents.find(entry => entry.id === configured.agent) ?? null : null;
      let resolved: { model: string; thinking?: string } | null = null;
      if (configured) {
        try { resolved = selection.target(configured); } catch { resolved = null; }
      }
      return {
        id: object.ref.id,
        title: snapshot?.title ?? "Agent",
        role: configured ? { id: configured.agent, description: agentConfig?.description ?? "" } : null,
        model: resolved?.model ?? configured?.model ?? null,
        thinking: resolved?.thinking ?? configured?.thinking ?? null,
        state: executionStateOf(object),
        linkedCount: history.resources.linkedTo(object.ref).length,
      };
    };
    return {
      calls: [implementCall(SummarizeIslandReply, async ({ nodeId }, { object, signal }) => {
        if (plugin.config(BuiltinSettings).get().islandSummaries)
          await controller.islandSummaries.request(agentObject(object.ref), nodeId, signal, utility);
        return null;
      }), implementCall(ReadAgentProfiles, async ({ sessionId, name }) => {
        try {
          const snapshot = plugin.session(sessionId).snapshot();
          const matches: AgentProfile[] = [];
          for (const resource of snapshot.resources.all()) {
            if (resource.ref.kind !== Agent.kind || resource.title !== name) continue;
            matches.push(profileOf(plugin.object(sessionId, Agent, resource.ref.id)));
          }
          return matches;
        } catch {
          return [];
        }
      }), implementCall(AttachAgentDirectories, async ({ paths }, context) => {
        const agent = agentObject(context.object.ref).ref;
        const session = plugin.session(agent.sessionId);
        const canonical = (raw: string) => {
          const resolved = resolve(resolveLocalPath(raw));
          return process.platform === "win32" ? resolved.toLowerCase() : resolved;
        };
        const unique = new Map<string, string>();
        for (const raw of paths) {
          const resolved = resolve(resolveLocalPath(raw));
          const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
          if (!unique.has(key)) unique.set(key, resolved);
        }
        let created = 0, linked = 0, alreadyLinked = 0;
        for (const [key, path] of unique) {
          context.signal.throwIfAborted();
          const snapshot = session.snapshot();
          const existing = snapshot.resources.all().find(resource => {
            if (resource.ref.kind !== Directory.kind) return false;
            const parsed = Directory.stateSchema.safeParse(resource.data);
            if (!parsed.success) return false;
            try { return canonical(parsed.data.path) === key; }
            catch { return false; }
          });
          if (existing) {
            if (snapshot.resources.linkedTo(agent).some(resource => resource.ref.id === existing.ref.id)) {
              alreadyLinked++;
            } else {
              session.link(agent, existing.ref);
              linked++;
            }
          } else {
            await session.create(CreateDirectory, { path, mode: "existing" }, { linkTo: agent, signal: context.signal });
            created++;
            linked++;
          }
        }
        return { created, linked, alreadyLinked };
      }), createShareImageCall(userAgent)],
      entries: [implementEntry(ConversationEntry, async (input, context) => {
        if (input.parts && input.prompt) throw new PluginApiError("invalid_argument", "Provide either parts or prompt, not both.");
        const parts = input.parts ?? (input.prompt ? [{ kind: "text" as const, text: input.prompt }] : undefined);
        const submissionId = input.submissionId ?? nanoid(16);
        const targetSelection = input.selection ?? { agent: plugin.config(BuiltinSettings).get().paradigm.defaultAgentId, model: null, thinking: null };
        let createdAgent: ResourceRef | undefined;
        let accepted: { ref: ResourceRef; input: SubmitAgentInputData } | undefined;
        const resources = input.resources;
        const directories = [...new Set((resources?.directories ?? []).map(path => path.trim()).filter(Boolean))];
        const creations = [...new Set((resources?.creations ?? []).map(id => id.trim()).filter(Boolean))];
        const submission = parts
          ? { submissionId, parts, mode: "follow" as const, sender: { kind: "user" as const } }
          : null;
        const sessionId = await plugin.sessions.create(`home:${submissionId}`, async preparation => {
          const preparedAgent = await preparation.prepare(CreateAgent, { selection: targetSelection });
          const acceptedInput = submission ? await preparation.prepareAction(preparedAgent, SubmitAgentInput, submission) : null;
          const preparedDirectories = await Promise.all(directories.map(path =>
            preparation.prepare(CreateDirectory, { path, mode: "existing" })));
          const preparedCreations = await Promise.all(creations.map(id =>
            agentCreations.prepare(plugin, id, preparation, id === CreateTerminal.id && directories[0] ? { cwd: directories[0] } : {})));
          const fallbackTitle = directories.length
            ? directories.map(path => basename(path) || path).join(", ").slice(0, 72)
            : targetSelection.agent;
          // Only input admission belongs here; model failures are reported by the Agent after commit.
          return { title: (acceptedInput ? inputSummary(acceptedInput.parts).slice(0, 72) : fallbackTitle) || "Session", initialize(session) {
            const agent = session.create(preparedAgent);
            createdAgent = agent;
            const createdDirectories = preparedDirectories.map(item => session.create(item));
            const createdResources = preparedCreations.map(item => session.create(item));
            const createdPool = createdResources.find(item => item.kind === SubagentPool.kind) ?? null;

            // Link every assembled resource to the starting Agent; share directories, Web, and MCP with the Subagent Pool too.
            for (const dir of createdDirectories) {
              session.link(agent.id, dir.id);
              if (createdPool) session.link(createdPool.id, dir.id);
            }
            for (const resource of createdResources) {
              session.link(agent.id, resource.id);
              if (createdPool && (resource.kind === WebResource.kind || resource.kind === McpHost.kind)) {
                session.link(createdPool.id, resource.id);
              }
            }

            if (acceptedInput) {
              // Start directly in the focused Agent island with the canvas tucked away.
              session.setInitialLayout({ islands: [{ objectId: agent.id }], focusedObjectId: agent.id, canvasVisible: false });
              admission.acceptInitial(acceptedInput, session.object(Agent, agent.id));
              accepted = { ref: agent, input: acceptedInput };
            } else {
              // Opening the workspace without an initial message lands directly on the canvas with assembled resources visible.
              session.setInitialLayout({ islands: [], canvasVisible: true });
            }
          } };
        }, { signal: context.signal, content: context.content, folderId: input.folderId ?? null });
        const agentId = createdAgent?.id ?? plugin.session(sessionId).snapshot().resources.all().find(item => item.ref.kind === Agent.kind)?.ref.id;
        if (!agentId) throw new PluginApiError("not_found", "The starting Agent is unavailable.");
        if (!accepted) {
          return { sessionId, agentId, status: parts ? "started" as const : "opened" as const };
        }
        const object = plugin.object(sessionId, Agent, accepted.ref.id);
        object.events.publish(AgentInputAccepted, { input: accepted.input, queued: false });
        controller.start(object, { interactive: accepted.input.interactive });
        return { sessionId, agentId, status: "started" as const };
      })],
      headlessCommands: [implementHeadlessCommand(RunConversationCommand, async (input, context) => {
        if (input.parts && input.prompt) throw new PluginApiError("invalid_argument", "Provide either parts or prompt, not both.");
        const parts = input.parts ?? (input.prompt ? [{ kind: "text" as const, text: input.prompt }] : undefined);
        const submissionId = input.submissionId ?? nanoid(16);
        // Reuse ConversationEntry to assemble the session topology before observing and submitting the initial message.
        const { sessionId, agentId } = await plugin.ipc.entries.invoke(ConversationEntry, {
          submissionId,
          ...(input.selection ? { selection: input.selection } : {}),
          ...(input.resources ? { resources: input.resources } : {}),
          ...(input.folderId !== undefined ? { folderId: input.folderId } : {}),
        }, { signal: context.signal });
        if (!parts) {
          return { sessionId, agentId, status: "opened" as const, text: null };
        }
        const session = plugin.session(sessionId);
        const agentRef: ResourceRef = { sessionId, id: agentId, kind: Agent.kind };
        const source = { sessionId, resourceId: agentId };
        type Boundary = { reason: AgentTurnEndReason; position: string | null; inputId: string | null };
        let accepted = false;
        let resolveEnd!: (value: Boundary) => void;
        let rejectEnd!: (error: unknown) => void;
        const end = new Promise<Boundary>((resolve, reject) => { resolveEnd = resolve; rejectEnd = reject; });
        const acceptedSub = plugin.ipc.events.subscribe(AgentInputAccepted, { source }, ({ data }) => {
          if (data.input.submissionId === submissionId) accepted = true;
        });
        const endedSub = plugin.ipc.events.subscribe(AgentTurnEnded, { source }, ({ data }) => {
          if (accepted) {
            resolveEnd({ reason: data.reason, position: data.position.nodeId, inputId: data.inputId });
          }
        });
        const onAbort = () => { void session.invoke(CancelAgent, agentRef, {}).catch(rejectEnd); };
        try {
          await Promise.all([acceptedSub.ready, endedSub.ready]);
          context.signal.throwIfAborted();
          await session.invoke(SubmitAgentInput, agentRef, {
            submissionId,
            parts,
            mode: "follow", requireIdle: true,
            sender: { kind: "user" },
            interactive: input.interactive ?? false,
          }, { signal: context.signal, content: context.content });
          await Promise.resolve();
          if (!accepted) throw new PluginApiError("conflict", "This submission has already been accepted.");
          acceptedSub.close();
          if (context.signal.aborted) onAbort();
          else context.signal.addEventListener("abort", onAbort, { once: true });
          const outcome = await Promise.race([end, endedSub.closed]);
          if (!("inputId" in outcome) || !outcome.inputId || !outcome.position) {
            throw new PluginApiError("unavailable", "Execution ended without an observable history boundary.");
          }
          const records = session.snapshot().records.all({ scope: "timeline", from: outcome.inputId });
          const endIndex = records.findIndex(record => record.id === outcome.position);
          if (endIndex < 0) throw new PluginApiError("unavailable", "The execution records are no longer on the current path.");
          const texts: string[] = [];
          for (const record of records.slice(1, endIndex + 1)) {
            if (record.source?.resource?.id !== agentId) continue;
            const decoded = decodeExecution(record);
            if (decoded?.status === "known" && decoded.data.block.kind === "text" && !decoded.data.block.phantom) {
              texts.push(decoded.data.block.text);
            }
          }
          return { sessionId, agentId, status: outcome.reason, text: texts.length ? texts.join("\n\n") : null };
        } finally {
          context.signal.removeEventListener("abort", onAbort);
          acceptedSub.close();
          endedSub.close();
        }
      })],
      transformerContracts: [AgentContextProjection],
      events: [AgentInputAccepted, AgentTurnEnded],
      topLevelTools: [
        createAgentStateTool({ agents, usage: plugin.languageModelProviderUsage }),
        createContextRecallTool(requests),
        createUpdateStepsTool(),
      ],
      tools: [createPeekTool(peekAgent), createSendTool(), createWaitTool(controller)],
      channels: [createPeekChannel(peekAgent)],
      resources: [implementResource(Agent, AgentView, {
        guidelines: [
          "This Agent has its own continuing conversation and resource links. Sending a message shares its contents, not your conversation or access to referenced resources.",
          "For this Agent to message you directly, it needs the reverse link with you as the resource and this Agent as the receiver. Its final response stays in its own conversation unless explicitly sent.",
        ],
        card: agentCard,
        template: { current: [AgentSelection], createTitle: generateAgentName },
        records: [AgentInputMessage, Execution, ToolExecution, ContextCheckpoint, ContextPruning],
        attach(_data, object, lifetime) {
          lifetime.defer(() => {
            feedback.delete(object.ref.id);
            turns.delete(object.ref.id);
            controller.clearPrediction(object.ref.id);
            controller.islandSummaries.clear(object.ref);
          });
        },
        links: { receive: true },
        creation: implementCreation(CreateAgent, {
          prepare(input) { selection.validate(input.selection); return { action: "accept" }; },
          create(input, object) {
            object.commit(writer => { writer.set(AgentSelection, { selection: input.selection }); });
            return { title: input.title ?? generateAgentName(), data: {} };
          },
        }),
        project(_data, object) {
          const value = object.get(AgentSelection);
          const drafts = object.get(AgentDrafts) ?? [];
          const transient = feedback.get(object);
          if (controller.running(object))
            return { agentId: object.ref.id, selection: value?.selection ?? null,
              executionState: "running" as const, executionStartedAt: controller.startedAt(object), drafts, prediction: null, islandSummary: null,
              feedback: [...transient.inline], manualThrough: transient.manualThrough, maintenance: [...transient.maintenance], activity: transient.activity };
          const history = object.session.snapshot();
          let turn = turns.get(object.ref.id);
          if (!turn || turn.nodeId !== history.position.nodeId) {
            turn = { nodeId: history.position.nodeId, state: projectAgentTurnState(history, object.ref.id) };
            turns.set(object.ref.id, turn);
          }
          return { agentId: object.ref.id, selection: value?.selection ?? null,
            executionState: turn.state, executionStartedAt: null, drafts,
            prediction: turn.state === "completed" ? controller.prediction(object) : null,
            islandSummary: turn.state === "completed" ? controller.islandSummaries.view(object) : null,
            feedback: [...transient.inline], manualThrough: transient.manualThrough, maintenance: [...transient.maintenance], activity: null };
        },
        async inspect(_data, object) {
          const profile = profileOf(object);
          return {
            type: Agent.kind,
            title: profile.title,
            ...(profile.role ? { role: profile.role.id, ...(profile.role.description ? { description: profile.role.description } : {}) } : {}),
            ...(profile.model ? { model: profile.model } : {}),
            ...(profile.thinking ? { thinking: profile.thinking } : {}),
            state: profile.state,
            reference: "Turn reference URLs use location turns/<input_record_id>.",
          };
        },
        actions: [
          implementAction(PredictAgentInput, { async execute({ replyId }, object) {
            if (plugin.config(BuiltinSettings).get().inputPrediction) controller.predict(object, replyId);
          } }),
          implementAction(SaveAgentDraft, { async execute(input, object) { saveDraft(object, input); } }),
          implementAction(SetAgentDraftMode, { async execute(input, object) { setDraftMode(object, input); } }),
          implementAction(ExchangeAgentDraft, { async execute(input, object) { exchangeDraft(object, input); } }),
          implementAction(DiscardAgentDraft, { async execute(input, object) { discardDraft(object, input); } }),
          implementAction(MoveAgentDraft, { async execute(input, object) { moveDraft(object, input); } }),
          implementAction(SubmitAgentInput, {
            async prepare(input, { object, signal, content }) { await admission.prepareSubmit(input, object, signal, content); return { action: "accept" }; },
            async execute(input, object) { if (admission.submit(input, object)) controller.start(object, { interactive: input.interactive }); },
          }),
          implementAction(ContinueAgent, {
            async prepare(_input, { object, signal, content }) { await admission.prepareResume(object, signal, content); return { action: "accept" }; },
            async execute(_input, object) { admission.resume(object); controller.start(object); },
          }),
          implementAction(ConfigureAgent, { async execute(input, object) {
            object.commit(writer => {
              const current = selectionOf(object);
              selection.validate(input.selection, current.selection);
              writer.set(AgentSelection, { selection: input.selection });
            });
            controller.clearPrediction(object.ref.id);
          } }),
          implementAction(CompactAgentConversation, { async execute(_input, object) {
            if (!controller.compact(object))
              throw new PluginApiError("rejected", "There is no conversation content to compact.", "nothing_to_compact", commandMessages.nothingToCompact);
          } }),
          implementAction(CancelAgent, { async execute(_input, object) { controller.cancel(object); } }),
        ],
      })],
    };
  });
}
