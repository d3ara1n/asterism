import { cardRenderer, creationEntry, toolRenderer, type RendererModule } from "@asterism-app/sdk/renderer";
import { ListTodo, FileText, Search, Pencil, Plus, Check, UserRoundCheck, Undo2, Trash2, ListPlus, RotateCcw } from "lucide-react";
import { prepareCodeView } from "@asterism-app/sdk/ui";
import { todoMessages as messages } from "../messages/todo";
import { todoListCard as appearance } from "../shared/card-appearance";
import { textWriteViews, textEditViews } from "../text-view";
import { BrowseTodoLists, CreateSharedTodoList, DeleteSharedTodoList, TodoListResource, TodoListView, CreateTodoListResource, TodoListItems, TodoRead, TodoGrep, TodoWrite, TodoEdit,
  ListTodoReferenceItems, ReadTodoItem, parseTodoItemLocation, todoItemLocation, TodoCreate, TodoClaim, TodoRelease, TodoComplete, TodoReopen, TodoDelete } from "./contract";
import { TodoListCard, TodoListHeader } from "./TodoListCard";
import { TodoTaskIsland } from "./TaskDetail";
import { TodoListInput } from "./creation";
import { claimViews, completeViews, createListViews, createViews, deleteListViews, deleteViews, grepViews, listsViews, pageViews,
  readViews, releaseViews, reopenViews } from "./tool-views";

export default {
  prepare: prepareCodeView,
  resources: [{ kind: TodoListResource.kind, label: messages.list, icon: <ListTodo size={16} />, card: appearance,
    referenceTargets: {
      kind: "list",
      async list({ calls, resource, signal }) {
        const tasks = await calls.invoke(ListTodoReferenceItems, {}, { object: resource, signal });
        return tasks.map(task => ({ label: task.title, location: todoItemLocation(task.id), keywords: [task.id], detail: messages[task.status] }));
      },
    },
    async open(location, { resource, calls, island, origin, focus, invoke, subscribe }) {
      const taskId = parseTodoItemLocation(location);
      if (!taskId) return false;
      const title = await calls.invoke(ReadTodoItem, { id: taskId }, { object: resource })
        .then(task => task.title, () => taskId);
      return island.open({
        key: `todo-task:${resource.sessionId}:${resource.id}:${taskId}`,
        label: title,
        icon: <ListTodo size={16} />,
        size: "content",
        origin,
        render: () => <TodoTaskIsland resource={resource} id={taskId} invoke={invoke} subscribe={subscribe} />,
      }, { focus });
    },
  }],
  cards: [cardRenderer(TodoListView, { ...appearance, Body: TodoListCard, Header: TodoListHeader })],
  creations: [creationEntry(CreateTodoListResource, { id: CreateTodoListResource.id, label: messages.list, icon: <ListTodo size={16} />,
    group: "resources", InputView: TodoListInput, triggers: { menu: {} } })],
  tools: [
    toolRenderer({ id: BrowseTodoLists.id, schema: BrowseTodoLists.output }, { label: messages.sharedLists, icon: <ListTodo size={14} />, ...listsViews }),
    toolRenderer({ id: CreateSharedTodoList.id, schema: CreateSharedTodoList.output }, { label: messages.newList, icon: <ListPlus size={14} />, ...createListViews }),
    toolRenderer({ id: DeleteSharedTodoList.id, schema: DeleteSharedTodoList.output }, { label: messages.deleteList, icon: <Trash2 size={14} />, ...deleteListViews }),
    toolRenderer(TodoListItems, { label: messages.listTasks, icon: <ListTodo size={14} />, ...pageViews }),
    toolRenderer(TodoRead, { label: messages.read, icon: <FileText size={14} />, ...readViews }),
    toolRenderer(TodoGrep, { label: messages.search, icon: <Search size={14} />, ...grepViews }),
    toolRenderer(TodoWrite, { label: messages.write, icon: <Pencil size={14} />, ...textWriteViews }),
    toolRenderer(TodoEdit, { label: messages.edit, icon: <Pencil size={14} />, ...textEditViews }),
    toolRenderer(TodoCreate, { label: messages.newTask, icon: <Plus size={14} />, ...createViews }),
    toolRenderer(TodoClaim, { label: messages.claim, icon: <UserRoundCheck size={14} />, ...claimViews }),
    toolRenderer(TodoRelease, { label: messages.release, icon: <Undo2 size={14} />, ...releaseViews }),
    toolRenderer(TodoComplete, { label: messages.complete, icon: <Check size={14} />, ...completeViews }),
    toolRenderer(TodoReopen, { label: messages.reopen, icon: <RotateCcw size={14} />, ...reopenViews }),
    toolRenderer(TodoDelete, { label: messages.deleteTask, icon: <Trash2 size={14} />, ...deleteViews }),
  ],
} satisfies RendererModule;
