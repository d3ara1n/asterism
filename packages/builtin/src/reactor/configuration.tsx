import { useId, useState } from "react";
import type { z } from "zod";
import { Settings2 } from "lucide-react";
import { ConfigureReactor, reactorCreateSchema } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererResource, type CreationInputProps } from "@asterism-app/sdk/renderer";
import { Field, FieldLabel, FormDialog, IconButton, Input } from "@asterism-app/sdk/ui";
import { AgentInput, useAgentChoice } from "../agent/creation";
import { reactorMessages as messages } from "../messages/reactor";
import type { ReactorCardData } from "./contract";

function useConcurrency(initial: number) {
  const [value, setValue] = useState(String(initial));
  const id = useId(), i18n = useI18n();
  const count = Number(value);
  return {
    count, invalid: !Number.isSafeInteger(count) || count < 1,
    field: (busy: boolean) => <Field>
      <FieldLabel htmlFor={id}>{i18n.text(messages.concurrency)}</FieldLabel>
      <Input id={id} type="number" min={1} step={1} required disabled={busy} value={value} onChange={e => setValue(e.target.value)} />
    </Field>,
  };
}

export function ReactorInput(props: CreationInputProps<z.input<typeof reactorCreateSchema>>) {
  const concurrency = useConcurrency(reactorCreateSchema.shape.concurrency.parse(undefined));
  return <AgentInput {...props} disabled={concurrency.invalid}
    resolve={input => props.resolve({ ...input, concurrency: concurrency.count })}>
    {concurrency.field(props.busy)}
  </AgentInput>;
}

type Settings = ReactorCardData["settings"];
function SettingsForm({ initial, close }: { initial: Settings; close(): void }) {
  const object = useRendererResource();
  const { selection, fields } = useAgentChoice(initial.selection);
  const concurrency = useConcurrency(initial.concurrency);
  return <FormDialog title={messages.settings} action={messages.save} onClose={close}
    disabled={!selection || concurrency.invalid || !object.view.ready}
    onSubmit={async () => {
      const result = await object.invoke(ConfigureReactor, { selection: selection!, concurrency: concurrency.count });
      return result.ok ? true : result.error.display ?? result.error.message;
    }}>
    {busy => <>{fields(busy)}{concurrency.field(busy)}</>}
  </FormDialog>;
}

export function SettingsAction({ settings }: { settings: Settings }) {
  const i18n = useI18n(), [open, setOpen] = useState(false);
  return <>
    <IconButton label={i18n.text(messages.settings)} onClick={() => setOpen(true)}><Settings2 /></IconButton>
    {open && <SettingsForm initial={settings} close={() => setOpen(false)} />}
  </>;
}
