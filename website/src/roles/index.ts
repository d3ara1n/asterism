import codex from "./codex.txt?raw";
import hermes from "./hermes.txt?raw";
import openclaw from "./openclaw.txt?raw";
import opencode from "./opencode.txt?raw";

export const roles = [
  {
    id: "codex",
    name: "Codex",
    upstream: { repository: "openai/codex", version: "rust-v0.177.3", license: "Apache-2.0" },
    description: "Asterism adaptation of OpenAI Codex. Develop plans through conversation, delegate independent investigations proactively and verify changes.",
    systemPrompt: codex,
  },
  {
    id: "opencode",
    name: "OpenCode",
    upstream: { repository: "anomalyco/opencode", version: "v2.5.1", license: "MIT" },
    description: "Asterism adaptation of OpenCode. Plan in conversation, incorporate corrections during work and delegate only on explicit instruction.",
    systemPrompt: opencode,
  },
  {
    id: "hermes",
    name: "Hermes Agent",
    upstream: { repository: "NousResearch/hermes-agent", version: "5562a1fda114d316c6583f0de0c1fb17a3dcf2f8", license: "MIT" },
    description: "Asterism adaptation of Hermes Agent. Load relevant skills, track multi-step work and verify each result with tools.",
    systemPrompt: hermes,
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    upstream: { repository: "openclaw/openclaw", version: "38c777c6562fa131626fbe0a70eaf51aad97c653", license: "MIT" },
    description: "Asterism adaptation of OpenClaw. Set up message monitoring and scheduled routines, agree on when to reply and guide the user through connection settings.",
    systemPrompt: openclaw,
  },
] as const;
