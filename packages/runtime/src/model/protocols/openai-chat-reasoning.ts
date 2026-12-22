import { ModelFailure } from "../contract.ts";
import type { Body } from "../request-encoding.ts";

export function encodeThinkingSwitch(body: Body, control: "enable_thinking" | "chat_template_kwargs.enable_thinking", enabled: boolean) {
  const nested = control === "chat_template_kwargs.enable_thinking";
  let owner: Body;
  if (!nested) owner = body;
  else if (body.chat_template_kwargs === undefined) owner = {};
  else if (body.chat_template_kwargs && typeof body.chat_template_kwargs === "object" && !Array.isArray(body.chat_template_kwargs))
    owner = body.chat_template_kwargs as Body;
  else throw new ModelFailure("configuration", "Extra request field \"chat_template_kwargs\" must be a JSON object.");
  if (Object.hasOwn(owner, "enable_thinking")) throw new ModelFailure("configuration", `The request already sets ${control}.`);
  if (nested) body.chat_template_kwargs = { ...owner, enable_thinking: enabled };
  else body.enable_thinking = enabled;
}
