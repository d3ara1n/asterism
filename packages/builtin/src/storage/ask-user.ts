import type { Json } from "@asterism-app/sdk/contracts";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

function migrateAnswers(data: Record<string, Json>, questions: Json | undefined): Record<string, Json> | null {
  if (typeof data.answer === "string" && Object.keys(data).length === 1) {
    const item = Array.isArray(questions) && questions.length === 1 ? object(questions[0]) : undefined;
    // Without an unambiguous question, keep the user's words at group level.
    // The old result allowed empty strings, which cannot stand alone as answer text.
    if (!data.answer.trim()) return { answers: [], message: JSON.stringify(data.answer) };
    if (typeof item?.id !== "string" || !item.id.trim() || typeof item.question !== "string" || !item.question.trim()
      || (item.type !== "text" && item.type !== "single" && item.type !== "multiple")) {
      return { answers: [], message: data.answer };
    }
    return { answers: [{ id: item.id, question: item.question, type: item.type, status: "answered", selected: [], text: data.answer }] };
  }
  if (!Array.isArray(data.answers)) return null;
  const notes: string[] = [];
  const answers = data.answers.map(value => {
    const item = object(value);
    if (typeof item?.comment !== "string") return value;
    const { comment, ...answer } = item;
    // A qualification belongs to its question, not to the selected option or custom answer.
    notes.push(`[${answer.id}] ${answer.question}\n${comment}`);
    return answer;
  });
  if (!notes.length) return null;
  if (typeof data.message === "string") notes.unshift(data.message);
  return { ...data, answers, message: notes.join("\n\n") };
}

function migrateOutcome(outcome: Record<string, Json>, questions: Json | undefined): Record<string, Json> | null {
  const data = object(outcome.data);
  if (!data) return null;
  const next = migrateAnswers(data, questions);
  if (!next) return null;
  // Only the exact default JSON projection is interchangeable with the encoded result.
  const part = Array.isArray(outcome.model) && outcome.model.length === 1 ? object(outcome.model[0]) : undefined;
  if (outcome.kind === "succeeded" && part?.kind === "text" && part.text === JSON.stringify(data)) {
    return { ...outcome, data: next, model: [{ ...part, text: JSON.stringify(next) }] };
  }
  return { ...outcome, data: next };
}

/** Version 7: tool names can be shared by plugins. Only rewrite the recorded builtin call itself. */
export function migrateAskUser(contract: string, data: Json): Json {
  const field = contract === "asterism.builtin/agent.execution" ? "block"
    : contract === "asterism.builtin/agent.tool-execution" ? "input" : null;
  const record = object(data);
  if (!record || !field) return data;
  const block = object(record[field]);
  if (block?.kind !== "toolcall" || block.name !== "ask_user") return data;
  const outcome = object(field === "block" ? block.outcome : record.output);
  const invocation = object(block.invocation);
  const implementation = object(outcome?.implementation) ?? object(invocation?.implementation);
  if (implementation?.id !== "asterism.builtin/ask-user") return data;

  const input = object(block.input);
  const args = input?.kind === "structured" ? object(input.value) : undefined;
  const question = typeof args?.question === "string" && args.question.trim() && Object.keys(args).length === 1
    ? { id: "q1", type: "text", question: args.question, required: true } : null;
  const questions = question ? [question] : args?.questions;
  const result = outcome && migrateOutcome(outcome, questions);
  if (!question && !result) return data;
  const call = question ? { ...block, input: { ...input, value: { questions: [question] } } } : block;
  if (!result) return { ...record, [field]: call };
  return field === "block" ? { ...record, block: { ...call, outcome: result } } : { ...record, input: call, output: result };
}
