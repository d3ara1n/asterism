import codex from "./codex.txt?raw";
import opencode from "./opencode.txt?raw";

export const roles = [
  {
    id: "codex",
    name: "Codex",
    version: "rust-v0.177.3",
    repository: "openai/codex",
    license: "Apache-2.0",
    description: "Asterism adaptation of OpenAI Codex. Develop plans through conversation, delegate independent investigations proactively and verify changes.",
    systemPrompt: codex,
  },
  {
    id: "opencode",
    name: "OpenCode",
    version: "v2.5.1",
    repository: "anomalyco/opencode",
    license: "MIT",
    description: "Asterism adaptation of OpenCode. Plan in conversation, incorporate corrections during work and delegate only on explicit instruction.",
    systemPrompt: opencode,
  },
] as const;
