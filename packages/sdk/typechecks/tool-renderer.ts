/** Tool view author example: the three states are declared in parallel, and the same component can be reused across phases. */
import { z } from "zod";
import { defineData, type Json, type StructuredImplementationContract, type ToolInput } from "@asterism-app/sdk/contracts";
import { toolRenderer, type ToolExecutionRenderProps, type ToolRendererDefinition } from "@asterism-app/sdk/renderer";

const Result = defineData("example.writer/write", z.object({ written: z.number() }));
const targetSchema = z.object({ path: z.string() });
const argsSchema = z.object({ content: z.string() });
export const checkedStages = {
  input: {
    headerRenderer(props) {
      // @ts-expect-error Partial JSON is not a validated target; narrow the type first.
      props.target.path;
      // @ts-expect-error No execution result exists during input streaming.
      props.result.data;
      return null;
    },
  },
  execution: {
    headerRenderer(props) {
      props.target.path.toUpperCase();
      props.args.content.length;
      // @ts-expect-error Waiting and execution phases do not yet have a final outcome.
      const terminal: "succeeded" = props.result?.kind;
      return terminal;
    },
  },
  result: {
    headerRenderer(props) {
      const terminal = props.result.kind;
      // @ts-expect-error Result views cannot receive output from ongoing execution.
      const running: "running" = terminal;
      return running;
    },
  },
} satisfies ToolRendererDefinition<z.infer<typeof Result.schema>, z.infer<typeof targetSchema>, z.infer<typeof argsSchema>>;

toolRenderer({ ...Result, targetSchema, tool: { argsSchema } }, checkedStages);

type Data = z.output<typeof Result.schema>;
type Args = z.output<typeof argsSchema>;
function ContentHeader({ args }: ToolExecutionRenderProps<Data, Json, Args>) {
  return args.content.trim();
}
const execution = { headerRenderer: ContentHeader };
toolRenderer({ ...Result, tool: { argsSchema } }, { execution });
// @ts-expect-error A typed component cannot supply a missing argument decoder.
toolRenderer(Result, { execution });
// @ts-expect-error Explicit type arguments cannot substitute for an argument schema either.
toolRenderer<Data, Json, Args>(Result, { execution });
// @ts-expect-error Validating the arguments does not validate the target.
toolRenderer({ ...Result, tool: { argsSchema } }, checkedStages);

toolRenderer({ ...Result, targetSchema: targetSchema.transform(target => target.path.length) }, {
  result: { headerRenderer({ target, args }) {
    // @ts-expect-error Without an argument schema the view must narrow raw JSON itself.
    args.content;
    return target.toFixed();
  } },
});

export function optionalTarget(contract: typeof Result & { targetSchema?: typeof targetSchema }) {
  const view = { ...contract, tool: { argsSchema } };
  // @ts-expect-error An optional decoder cannot guarantee a target with a path.
  toolRenderer(view, checkedStages);
  return toolRenderer(view, { result: { headerRenderer: ({ target, args }) => target === null ? null : args.content.trim() } });
}

export function registerView<S extends Json, T extends ToolInput, A extends ToolInput, D extends Json>(
  contract: StructuredImplementationContract<S, T, A, D>, definition: ToolRendererDefinition<D, T, A>,
) {
  return toolRenderer(contract, definition);
}
