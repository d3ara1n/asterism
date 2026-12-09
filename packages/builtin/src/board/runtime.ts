import { nanoid } from "nanoid";
import { z } from "zod";
import type { ResourceRef, ResourceSnapshot, SessionSnapshot } from "@asterism-app/sdk/contracts";
import {
  defineModule, implementAction, implementCall, implementCreation, implementResource, implementTool,
  PluginApiError, type ObjectExecutor, type ObjectReader, type ToolCaller,
} from "@asterism-app/sdk/runtime";
import { Agent, SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { agentServices, defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { boardCard } from "../shared/card-appearance.ts";
import {
  Board, BoardChanged, BoardClaim, BoardDelete, BoardList, BoardPlan, BoardRead, BoardUpdate, BoardView,
  CreateBoard, InvokeBoardMutation, ListBoardReferenceItems, MutateBoard, ReadBoardState, boardCreateSchema,
  type BoardCardData, type BoardPreviewItem,
} from "./contract.ts";
import {
  applyBoardClaim, applyBoardDelete, applyBoardPlan, applyBoardUpdate, BoardError,
  computeTargetedNotifications, createInitialBoardState, type ActorResolver, type ExposedAgentInfo,
} from "./engine.ts";
import { claimToModel, deleteToModel, listToModel, planToModel, readToModel, updateToModel } from "./format.ts";
import {
  actorEquals, buildBlocksMap, buildTaskMap, computeCounts, deriveTaskState, normalizeTaskId,
  summarizeGroups, toModelTaskDetail, toTaskSummary,
  type BoardActor, type BoardListTarget, type BoardOp, type BoardState, type BoardViewAgent,
} from "./model.ts";
import { BOARD_SNAPSHOT_INTERVAL, foldBoardState, formatBoardNotification } from "./timeline.ts";

const userActor: BoardActor = { kind: "user" };
const callerActor = (caller: ToolCaller): BoardActor => ({
  kind: "agent",
  resourceId: caller.ref.id,
  title: caller.title,
});

function buildPreview(state: BoardState): BoardPreviewItem[] {
  const taskMap = buildTaskMap(state.tasks);
  const blocks = buildBlocksMap(state.tasks);
  const weight = (status: BoardState["tasks"][number]["status"]) => {
    switch (status) {
      case "review": return 0;
      case "in_progress": return 1;
      case "todo": return 2;
      case "done": return 3;
      case "cancelled": return 4;
    }
  };
  return [...state.tasks]
    .filter(task => task.status !== "done" && task.status !== "cancelled")
    .sort((a, b) => weight(a.status) - weight(b.status))
    .slice(0, 4)
    .map(task => ({
      id: task.id,
      title: task.title,
      status: task.status,
      ownerTitle: task.owner ? (task.owner.kind === "user" ? "User" : task.owner.title) : null,
      reviewerTitle: task.reviewer ? (task.reviewer.kind === "user" ? "User" : task.reviewer.title) : null,
      isBlocked: deriveTaskState(task, taskMap, blocks).isBlocked,
      revision: task.revision,
    }));
}

function makeActorResolver(snapshot: SessionSnapshot, caller: BoardActor): ActorResolver {
  const sessionAgents = snapshot.resources.all().filter(item => item.ref.kind === Agent.kind);
  return (selector: string | null): BoardActor | null => {
    if (selector === null) return null;
    const trimmed = selector.trim();
    if (!trimmed) return null;
    if (trimmed === "user") return userActor;
    if (trimmed === "self") return caller;
    const byId = sessionAgents.find(item => item.ref.id === trimmed);
    if (byId) return { kind: "agent", resourceId: byId.ref.id, title: byId.title };
    const byTitle = sessionAgents.filter(item => item.title === trimmed);
    if (byTitle.length === 1) {
      return { kind: "agent", resourceId: byTitle[0]!.ref.id, title: byTitle[0]!.title };
    }
    if (byTitle.length > 1) {
      throw new BoardError("ambiguous_actor", `Multiple Agents share the title "${trimmed}". Pass the Agent's resource ID instead.`);
    }
    throw new BoardError("actor_not_found", `Actor "${trimmed}" was not found in this session.`);
  };
}

function matchesActorFilter(
  actual: BoardActor | null,
  filter: string,
  caller: BoardActor,
  resolveActor: ActorResolver,
): boolean {
  if (filter === "unassigned") return actual === null;
  if (filter === "self") return actorEquals(actual, caller);
  if (filter === "user") return actual?.kind === "user";
  try {
    const resolved = resolveActor(filter);
    return actorEquals(actual, resolved);
  } catch {
    return actual?.kind === "agent" && (actual.resourceId === filter || actual.title === filter);
  }
}

export default defineModule(plugin => {
  const agents = agentServices(plugin);

  const agentTypeOf = (snapshot: ResourceSnapshot): string => {
    try { return agents.describe(snapshot.ref).type; }
    catch { return snapshot.ref.kind; }
  };

  const sessionAgentsOf = (snapshot: SessionSnapshot, boardRef: ResourceRef): {
    all: BoardViewAgent[];
    exposed: ExposedAgentInfo[];
  } => {
    const exposedIds = new Set(
      snapshot.resources.linkedTo(boardRef)
        .filter(item => item.ref.kind === Agent.kind)
        .map(item => item.ref.id),
    );
    const all: BoardViewAgent[] = [];
    const exposed: ExposedAgentInfo[] = [];
    const seen = new Set<string>();
    for (const item of snapshot.resources.all()) {
      if (item.ref.kind !== Agent.kind || seen.has(item.ref.id)) continue;
      seen.add(item.ref.id);
      const isExposed = exposedIds.has(item.ref.id);
      all.push({
        resourceId: item.ref.id,
        title: item.title,
        type: agentTypeOf(item),
        exposed: isExposed,
      });
      if (isExposed) {
        exposed.push({ resourceId: item.ref.id, title: item.title });
      }
    }
    return { all, exposed };
  };

  const commitChange = (
    object: ObjectExecutor,
    before: BoardState,
    deltaChain: number,
    nextState: BoardState,
    ops: readonly BoardOp[],
    summary: string,
    actor: BoardActor,
    touchedTextFields?: ReadonlyMap<string, readonly string[]>,
  ): { title: string; events: string[] }[] => {
    if (!ops.length) return [];
    const shouldSnapshot = deltaChain + 1 >= BOARD_SNAPSHOT_INTERVAL;
    object.commit(writer => {
      if (shouldSnapshot) {
        writer.append(BoardChanged, { kind: "snapshot", state: nextState, summary, actor });
      } else {
        writer.append(BoardChanged, {
          kind: "ops",
          ops: [...ops],
          nextGroupSeq: nextState.nextGroupSeq,
          nextTaskSeq: nextState.nextTaskSeq,
          summary,
          actor,
        });
      }
    });

    const afterSnapshot = object.session.snapshot();
    const { exposed } = sessionAgentsOf(afterSnapshot, object.ref);
    const deliveries = computeTargetedNotifications({
      before,
      after: nextState,
      actor,
      exposedAgents: exposed,
      touchedTextFields,
    });
    const boardTitle = object.snapshot()?.title ?? "Board";
    const notified: { title: string; events: string[] }[] = [];

    for (const delivery of deliveries) {
      notified.push({
        title: delivery.recipient.title,
        events: delivery.items.map(item => item.event),
      });
      const text = formatBoardNotification({
        boardId: object.ref.id,
        boardTitle,
        actor,
        items: delivery.items,
      });
      const recipientRef: ResourceRef = {
        sessionId: object.ref.sessionId,
        id: delivery.recipient.resourceId,
        kind: Agent.kind,
      };
      plugin.tasks.start(`board-notice:${nanoid()}`, signal =>
        plugin.session(recipientRef.sessionId).invoke(SubmitAgentInput, recipientRef, {
          submissionId: nanoid(16),
          mode: "follow",
          parts: [{ kind: "text", text }],
          sender: { kind: "event", resource: { ...object.ref }, name: boardTitle },
        }, { signal }), { object: object.ref, affectsHistory: false });
    }

    return notified;
  };

  const cardViewOf = (object: ObjectReader): BoardCardData => {
    const snapshot = object.session.snapshot();
    const folded = foldBoardState(snapshot, object.ref.id);
    return {
      goal: folded.state.goal,
      counts: computeCounts(folded.state.tasks),
      groupCount: folded.state.groups.length,
      latestRecordId: folded.latestRecordId,
      preview: buildPreview(folded.state),
    };
  };

  const runTool = <T>(work: () => T): { kind: "succeeded"; data: T } | { kind: "rejected"; error: { code: string; message: string } } => {
    try {
      return { kind: "succeeded", data: work() };
    } catch (error) {
      if (error instanceof BoardError) {
        return { kind: "rejected", error: { code: error.code, message: error.message } };
      }
      if (error instanceof PluginApiError) {
        return { kind: "rejected", error: { code: error.reason ?? error.code, message: error.message } };
      }
      throw error;
    }
  };

  const listTasksFor = (state: BoardState, target: BoardListTarget | null, caller: BoardActor, resolveActor: ActorResolver) => {
    const taskMap = buildTaskMap(state.tasks);
    const blocks = buildBlocksMap(state.tasks);
    const view = target?.view ?? "all";
    const statusSet = target?.status ? new Set(target.status) : null;
    const tasks = state.tasks
      .filter(task => {
        const derived = deriveTaskState(task, taskMap, blocks);
        if (view === "ready" && !derived.isReady) return false;
        if (view === "blocked" && (!derived.isBlocked || task.status === "done" || task.status === "cancelled")) return false;
        if (view === "review" && task.status !== "review") return false;
        if (view === "mine" && !actorEquals(task.owner, caller) && !actorEquals(task.reviewer, caller)) return false;
        if (target?.groupId !== undefined && task.groupId !== target.groupId) return false;
        if (statusSet && !statusSet.has(task.status)) return false;
        if (target?.owner !== undefined && !matchesActorFilter(task.owner, target.owner, caller, resolveActor)) return false;
        if (target?.reviewer !== undefined && !matchesActorFilter(task.reviewer, target.reviewer, caller, resolveActor)) return false;
        return true;
      })
      .map(task => toTaskSummary(task, taskMap, blocks));

    return {
      goal: state.goal,
      counts: computeCounts(state.tasks),
      groups: summarizeGroups(state),
      tasks,
      totalTasks: state.tasks.length,
    };
  };

  return {
    calls: [
      implementCall(ReadBoardState, async (_input, context) => {
        const snapshot = context.object.session.snapshot();
        const folded = foldBoardState(snapshot, context.object.ref.id);
        const { all } = sessionAgentsOf(snapshot, context.object.ref);
        return {
          state: folded.state,
          counts: computeCounts(folded.state.tasks),
          agents: all,
          latestRecordId: folded.latestRecordId,
        };
      }),
      implementCall(ListBoardReferenceItems, async (_input, context) => {
        const snapshot = context.object.session.snapshot();
        const folded = foldBoardState(snapshot, context.object.ref.id);
        return folded.state.tasks.map(task => ({ id: task.id, title: task.title, status: task.status }));
      }),
      implementCall(InvokeBoardMutation, async (input, { object, signal }) => {
        await plugin.session(object.ref.sessionId).invoke(MutateBoard, object.ref, input, { signal });
        return null;
      }),
    ],
    resources: [implementResource(Board, BoardView, {
      card: boardCard,
      links: { receive: true },
      records: [BoardChanged],
      template: { current: [] },
      creation: implementCreation(CreateBoard, {
        create(input, object) {
          const initial = createInitialBoardState(input.goal);
          if (initial.goal !== null) {
            object.commit(writer => {
              writer.append(BoardChanged, {
                kind: "snapshot",
                state: initial,
                summary: "Set initial goal",
                actor: userActor,
              });
            });
          }
          return { title: input.title?.trim() || "Board", data: {} };
        },
      }),
      project(_data, object) {
        return cardViewOf(object);
      },
      async inspect(_data, object) {
        const snapshot = object.session.snapshot();
        const folded = foldBoardState(snapshot, object.ref.id);
        const { exposed } = sessionAgentsOf(snapshot, object.ref);
        return {
          goal: folded.state.goal,
          counts: computeCounts(folded.state.tasks),
          groupCount: folded.state.groups.length,
          exposedAgentCount: exposed.length,
          description: "Timeline-backed project Board for structured goals, parallel groups, DAG task dependencies, and review/refine tracking. Notifications are strictly targeted to exposed owners, reviewers, and explicit [Name](agent:<name>) mentions; unassigned tasks never broadcast. Task reference URLs use location items/<task_id>.",
        };
      },
      actions: [
        implementAction(MutateBoard, {
          async execute(input, object) {
            const snapshot = object.session.snapshot();
            const folded = foldBoardState(snapshot, object.ref.id);
            const resolveActor = makeActorResolver(snapshot, userActor);
            const now = new Date().toISOString();
            try {
              switch (input.action) {
                case "set_goal": {
                  const planned = applyBoardPlan(folded.state, { goal: input.goal }, userActor, now, resolveActor);
                  commitChange(object, folded.state, folded.deltaChain, planned.state, planned.ops, planned.summary, userActor);
                  break;
                }
                case "upsert_group": {
                  const planned = applyBoardPlan(folded.state, {
                    groups: [{ action: "upsert", id: input.id, title: input.title, description: input.description }],
                  }, userActor, now, resolveActor);
                  commitChange(object, folded.state, folded.deltaChain, planned.state, planned.ops, planned.summary, userActor);
                  break;
                }
                case "delete_group": {
                  const deleted = applyBoardDelete(folded.state, {
                    kind: "group",
                    id: input.id,
                    moveTasksTo: input.moveTasksTo ?? null,
                  });
                  commitChange(object, folded.state, folded.deltaChain, deleted.state, deleted.ops, deleted.summary, userActor);
                  break;
                }
                case "create_task": {
                  const { action: _action, ...taskInput } = input;
                  const planned = applyBoardPlan(folded.state, { tasks: [taskInput] }, userActor, now, resolveActor);
                  commitChange(object, folded.state, folded.deltaChain, planned.state, planned.ops, planned.summary, userActor, planned.touchedTextFields);
                  break;
                }
                case "update_task": {
                  const updated = applyBoardUpdate(folded.state, input.id, input.patch, userActor, now, resolveActor);
                  if (updated.changed) {
                    commitChange(object, folded.state, folded.deltaChain, updated.state, updated.ops, updated.summary, userActor, updated.touchedTextFields);
                  }
                  break;
                }
                case "delete_task": {
                  const deleted = applyBoardDelete(folded.state, { kind: "task", id: input.id });
                  commitChange(object, folded.state, folded.deltaChain, deleted.state, deleted.ops, deleted.summary, userActor);
                  break;
                }
              }
            } catch (error) {
              if (error instanceof BoardError) {
                const kind = error.code.endsWith("_not_found") ? "not_found" : "invalid_argument";
                throw new PluginApiError(kind, error.message, error.code);
              }
              throw error;
            }
          },
        }),
      ],
    })],
    tools: [
      implementTool(BoardList, {
        async call(_state, target, _args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const caller = callerActor(context.caller);
            const resolveActor = makeActorResolver(snapshot, caller);
            return listTasksFor(folded.state, target, caller, resolveActor);
          });
        },
        toModel: listToModel,
      }),
      implementTool(BoardRead, {
        async call(_state, target, _args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const taskMap = buildTaskMap(folded.state.tasks);
            const blocks = buildBlocksMap(folded.state.tasks);
            const tasks = [];
            const missingIds: string[] = [];
            const seen = new Set<string>();
            for (const rawId of target.taskIds) {
              const id = normalizeTaskId(rawId);
              if (seen.has(id)) continue;
              seen.add(id);
              const task = taskMap.get(id);
              if (!task) missingIds.push(id);
              else tasks.push(toModelTaskDetail(task, taskMap, blocks));
            }
            return { tasks, missingIds };
          });
        },
        toModel: readToModel,
      }),
      implementTool(BoardPlan, {
        async call(_state, _target, args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const caller = callerActor(context.caller);
            const resolveActor = makeActorResolver(snapshot, caller);
            const now = new Date().toISOString();
            const planned = applyBoardPlan(folded.state, args, caller, now, resolveActor);
            const notified = commitChange(
              context.object,
              folded.state,
              folded.deltaChain,
              planned.state,
              planned.ops,
              planned.summary,
              caller,
              planned.touchedTextFields,
            );
            return {
              goal: planned.state.goal,
              createdGroups: [...planned.createdGroups],
              updatedGroups: [...planned.updatedGroups],
              removedGroups: [...planned.removedGroups],
              createdTasks: [...planned.createdTasks],
              counts: computeCounts(planned.state.tasks),
              notified,
            };
          });
        },
        toModel: planToModel,
      }),
      implementTool(BoardUpdate, {
        async call(_state, target, args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const caller = callerActor(context.caller);
            const resolveActor = makeActorResolver(snapshot, caller);
            const now = new Date().toISOString();
            const updated = applyBoardUpdate(folded.state, target.id, args, caller, now, resolveActor);
            const notified = updated.changed
              ? commitChange(
                  context.object,
                  folded.state,
                  folded.deltaChain,
                  updated.state,
                  updated.ops,
                  updated.summary,
                  caller,
                  updated.touchedTextFields,
                )
              : [];
            const taskMap = buildTaskMap(updated.state.tasks);
            const blocks = buildBlocksMap(updated.state.tasks);
            return {
              changed: updated.changed,
              task: toModelTaskDetail(updated.task, taskMap, blocks),
              unblockedTaskIds: [...updated.unblockedTaskIds],
              notified,
            };
          });
        },
        toModel: updateToModel,
      }),
      implementTool(BoardClaim, {
        async call(_state, target, _args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const caller = callerActor(context.caller);
            const now = new Date().toISOString();
            const claimed = applyBoardClaim(folded.state, target.id, caller, now);
            if (claimed.changed) {
              commitChange(context.object, folded.state, folded.deltaChain, claimed.state, claimed.ops, claimed.summary, caller);
            }
            const taskMap = buildTaskMap(claimed.state.tasks);
            const blocks = buildBlocksMap(claimed.state.tasks);
            return {
              changed: claimed.changed,
              task: toModelTaskDetail(claimed.task, taskMap, blocks),
            };
          });
        },
        toModel: claimToModel,
      }),
      implementTool(BoardDelete, {
        async call(_state, target, _args, context) {
          return runTool(() => {
            const snapshot = context.object.session.snapshot();
            const folded = foldBoardState(snapshot, context.object.ref.id);
            const caller = callerActor(context.caller);
            const deleted = applyBoardDelete(folded.state, target);
            const notified = commitChange(
              context.object,
              folded.state,
              folded.deltaChain,
              deleted.state,
              deleted.ops,
              deleted.summary,
              caller,
            );
            return {
              kind: target.kind,
              deletedId: deleted.deletedId,
              affectedTaskIds: [...deleted.affectedTaskIds],
              notified,
            };
          });
        },
        toModel: deleteToModel,
      }),
    ],
  };
});

export const boardCreation = defineAgentCreation({
  id: CreateBoard.id,
  creation: CreateBoard,
  description: "Create a session project Board with optional goal, parallel groups, DAG task dependencies, and review/refine tracking.",
  inputSchema: boardCreateSchema.extend({
    resources: z.array(z.string().min(1)).optional()
      .describe("Agent IDs from your current linked resources to expose to the new Board for targeted notifications."),
    expose_self: z.boolean().optional()
      .describe("Expose yourself to the new Board so targeted task events or mentions can notify you. Defaults to false."),
  }).describe("Optional Board title, initial goal, and initially exposed Agents."),
  toInput: ({ resources: _resources, expose_self: _exposeSelf, ...input }) => input,
  toOptions: ({ resources, expose_self }) => ({ resources, exposeSelf: expose_self }),
  guidelines: [
    "Board state is stored in session timeline history and follows history rewind and branch selection.",
    "Link direction controls access (Agent -> Board) and notification exposure (Board -> Agent) independently. Notifications route strictly to explicit owners, reviewers, and [Name](agent:<name>) mentions; unassigned tasks never broadcast.",
  ],
});
