import { expect, it } from "vitest";
import { responsesCreate } from "./responses-continuation.ts";

const user = { role: "user", content: "Read the file" };
const options = { store: false, stream: true, instructions: "Use tools." };
const reasoning = { type: "reasoning", id: "rs_1", encrypted_content: "ciphertext", summary: [] };
const call = { type: "custom_tool_call", call_id: "call_1", name: "read", input: "file.txt" };
const result = { type: "custom_tool_call_output", call_id: "call_1", output: "Contents" };
const previous = responsesCreate({ ...options, input: [user] }).prefix({
  id: "resp_1", output: [reasoning, { type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text: "Reading" }] }, call],
});
const message = { role: "assistant", content: "Reading" };
const input = [user, reasoning, message, call, result];

it("reuses the response only when the local projection includes its whole output", () => {
  const { event } = responsesCreate({ ...options, input }, previous);
  expect(event).toEqual({ type: "response.create", store: false, instructions: options.instructions, previous_response_id: "resp_1", input: [result] });
});

it("starts a fresh chain when compaction retains the preceding conversation as a prefix", () => {
  const window = [...input, { type: "compaction", id: "cmp_1", encrypted_content: "opaque" }];
  const { event } = responsesCreate({ ...options, input: [...window, user] }, previous, window.length);
  expect(event).not.toHaveProperty("previous_response_id");
  expect(event.input).toEqual([...window, user]);
});

it.each([
  { reason: "a changed input", input: [{ ...user, content: "Another file" }, ...input.slice(1)] },
  { reason: "omitted reasoning", input: [user, message, call, result] },
  { reason: "different private reasoning", input: [user, { ...reasoning, encrypted_content: "other" }, message, call, result] },
  { reason: "a different explicit message ID", input: [user, reasoning, { ...message, id: "msg_2" }, call, result] },
  { reason: "a rewritten call", input: [user, reasoning, message, { ...call, input: "other.txt" }, result] },
  { reason: "a new system prompt", input, instructions: "Different instructions." },
])("sends full local input after $reason", ({ reason: _, ...request }) => {
  const { event } = responsesCreate({ ...options, ...request }, previous);
  expect(event).not.toHaveProperty("previous_response_id");
  expect(event.input).toEqual(request.input);
});
