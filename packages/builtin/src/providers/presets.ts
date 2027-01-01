import { defineMessages, type LanguageModelProviderPreset, type LanguageModelProviderConnection } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { usageMessages } from "../messages/usage.ts";

const presetMessages = builtin.messages("en", defineMessages({
  mainlandChina: { id: "providerPreset.mainlandChina", defaultMessage: "Mainland China" },
  international: { id: "providerPreset.international", defaultMessage: "International" },
  beijing: { id: "providerPreset.beijing", defaultMessage: "Beijing" },
  singapore: { id: "providerPreset.singapore", defaultMessage: "Singapore" },
}));

/** Official entry points fix connection details; the editor consumes only rules and does not recognize preset identities. */
const baseFixedFields: NonNullable<LanguageModelProviderConnection["fixedFields"]> = ["protocol", "transport", "baseUrl", "auth", "compatibility", "usage"];
const fixedFields: NonNullable<LanguageModelProviderConnection["fixedFields"]> = [...baseFixedFields, "compaction"];

/** Zhipu and Z.ai use the same Responses adapter; region selects only the address, while billing products retain separate credential guidance. */
const zaiResponses = (baseUrl: string): LanguageModelProviderPreset["connection"] => ({
  protocol: "openai-responses", baseUrl, auth: "api_key", fixedFields,
  compatibility: [{ id: "responsesReasoning", value: { content: "object", encryptedContent: false, summary: false } }],
});

function arkPreset(plan?: "Agent Plan" | "Coding Plan"): LanguageModelProviderPreset {
  const consoleUrl = "https://ark.volcengine.com/region:cn-beijing";
  const agent = plan === "Agent Plan";
  const path = agent ? "plan/" : plan ? "coding/" : "";
  return {
    id: agent ? "volcano-ark-agent" : plan ? "volcano-ark-coding" : "volcano-ark",
    name: "Volcano Ark", iconId: "volcengine", billing: plan ? "subscription" : "usage", ...(plan && { plan }),
    connection: { fixedFields, protocol: "openai-responses", baseUrl: `https://ark.cn-beijing.volces.com/api/${path}v3`, auth: "api_key",
      compatibility: [
        { id: "systemMessageInMessages", value: { role: "system" } },
        { id: "responsesReasoning", value: { preserveInputId: true, requireInputStatus: true } },
        { id: "responsesWrapFreeformTools" },
      ] },
    keyUrl: `${consoleUrl}/${agent ? "subscription/agent-plan" : "apiKey"}`,
    sources: [`${consoleUrl}/docs/create-model-responses-api`, `${consoleUrl}/docs/agent-model-invocation-practice`,
      `${consoleUrl}/docs/${agent ? "agent-plan-personal-codex" : plan ? "coding-plan-personal-ai-codex" : "base-url-and-authentication"}`],
    verifiedOn: "2026-12-13", keywords: ["volcengine", "火山引擎", "方舟", "doubao", "豆包", "seed"],
  };
}

function bailianPreset(product: "beijing" | "singapore" | "token" | "coding"): LanguageModelProviderPreset {
  const docs = "https://www.alibabacloud.com/help/en/model-studio";
  const endpoint = {
    beijing: ["dashscope.aliyuncs.com/compatible-mode", "cn-beijing/settings/api-key"],
    singapore: ["dashscope-intl.aliyuncs.com/compatible-mode", "ap-southeast-1/settings/api-key"],
    token: ["token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode", "subscription/token-plan/personal"],
    coding: ["coding-intl.dashscope.aliyuncs.com", "ap-southeast-1/subscription/coding-plan"],
  } as const;
  const [base, key] = endpoint[product];
  const coding = product === "coding";
  const plan = coding ? "Coding Plan" : product === "token" ? "Token Plan" : null;
  return {
    id: `bailian-${product}`, name: "Alibaba Model Studio", iconId: "bailian", billing: plan ? "subscription" : "usage",
    ...(plan && { plan }), region: product === "beijing" ? presetMessages.beijing : presetMessages.singapore,
    connection: { fixedFields, protocol: coding ? "openai-chat" : "openai-responses", baseUrl: `https://${base}/v1`, auth: "api_key",
      compatibility: coding ? [
        { id: "chatReasoning", value: { control: "enable_thinking", content: "reasoning_content", replay: true } },
      ] : [
        { id: "responsesReasoning", value: { encryptedContent: false, requireInputSummary: true, preserveInputId: true } },
        { id: "responsesAdjacentToolResults" },
      ] },
    keyUrl: `https://modelstudio.console.alibabacloud.com/${key}`,
    sources: [`${docs}/base-url`, `${docs}/codex`, `${docs}/${coding ? "qwen-function-calling" : "qwen-api-via-openai-responses"}`],
    verifiedOn: "2026-12-13", keywords: ["bailian", "aliyun", "dashscope", "qwen", "阿里云", "百炼", "通义千问"],
  };
}

function siliconFlowPreset(mainland: boolean): LanguageModelProviderPreset {
  const domain = mainland ? "siliconflow.cn" : "siliconflow.com";
  return {
    id: mainland ? "siliconflow-cn" : "siliconflow", name: "SiliconFlow", iconId: "siliconcloud", billing: "usage",
    region: mainland ? presetMessages.mainlandChina : presetMessages.international,
    connection: { fixedFields, protocol: "openai-chat", baseUrl: `https://api.${domain}/v1`, auth: "api_key",
      compatibility: [{ id: "chatReasoning", value: { control: "enable_thinking", content: "reasoning_content", replay: true } }] },
    keyUrl: `https://cloud.${domain}/account/ak`,
    sources: [`https://docs.${domain}/${mainland ? "cn" : "en"}/userguide/quickstart`,
      "https://docs.siliconflow.com/en/userguide/guides/interleaved-thinking",
      "https://docs.siliconflow.com/en/api-reference/chat-completions/chat-completions"],
    verifiedOn: "2026-12-13", keywords: ["siliconcloud", "硅基流动"],
  };
}

function miniMaxPreset(mainland: boolean, billing: "usage" | "subscription"): LanguageModelProviderPreset {
  const domain = mainland ? "minimax.cn" : "minimax.io";
  const platform = `https://platform.${domain}`;
  const subscription = billing === "subscription";
  return {
    id: `minimax${subscription ? "-plan" : ""}${mainland ? "-cn" : ""}`,
    name: "MiniMax", iconId: "minimax", billing, region: mainland ? presetMessages.mainlandChina : presetMessages.international,
    ...(subscription && { plan: "M Plan" }),
    connection: { fixedFields, protocol: "openai-responses", baseUrl: `https://api.${domain}/v1`, auth: "api_key",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }],
      ...(subscription && { usage: "minimax-plan" }) },
    keyUrl: `${platform}/user-center/${subscription ? "payment/token-plan" : "basic-information/interface-key"}`,
    sources: [`${platform}/docs/api-reference/responses-create`, `${platform}/docs/${subscription ? "m-plan/faq" : "api-reference/api-overview"}`],
    verifiedOn: "2026-11-26", keywords: ["minimax", "稀宇", ...(subscription ? ["token plan", "coding plan"] : [])],
  };
}

/** Billing entries share inference endpoints and the key-selected account usage implementation. */
function commandCodePreset(id: string, billing: "usage" | "subscription", protocol: "openai-responses" | "anthropic"): LanguageModelProviderPreset {
  return {
    id, name: "Command Code", iconId: "commandcode", billing,
    connection: { fixedFields, protocol, baseUrl: "https://api.commandcode.ai/provider/v1", auth: "api_key", compatibility: [], usage: "commandcode" },
    keyUrl: "https://commandcode.ai/settings/keys",
    sources: ["https://commandcode.ai/docs/provider", "https://commandcode.ai/docs/plans/goat", "https://commandcode.ai/docs/resources/usage-limits"],
    verifiedOn: "2026-11-12", keywords: ["commandcode", "goat", "pro", "max", "coding", "provider"],
  };
}

/** Both billing products use the same Responses endpoint but their API keys are not interchangeable. */
function unisoundPreset(billing: "usage" | "subscription"): LanguageModelProviderPreset {
  const subscription = billing === "subscription";
  const platform = "https://maas.unisound.com";
  return {
    id: subscription ? "unisound-plan" : "unisound", name: "Unisound", billing,
    ...(subscription && { plan: "U Plan" }),
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://maas-api.unisound.com/v1", auth: "api_key", compatibility: [] },
    keyUrl: `${platform}/admin/${subscription ? "subscript" : "project/api-key"}`,
    sources: [`${platform}/docs/toolAI/codex`, `${platform}/docs/api/text/responses-compatible`],
    verifiedOn: "2026-12-01", keywords: ["unisound", "云知声", "u2", ...(subscription ? ["u plan", "token plan"] : [])],
  };
}

function senseNovaPlanPreset(mainland: boolean): LanguageModelProviderPreset {
  const domain = mainland ? "sensenova.cn" : "sensenova.ai";
  const platform = `https://platform.${domain}`;
  return {
    id: mainland ? "sensenova-plan-cn" : "sensenova-plan", name: "SenseNova", iconId: "sensenova",
    billing: "subscription", plan: "Token Plan", region: mainland ? presetMessages.mainlandChina : presetMessages.international,
    connection: { fixedFields, protocol: "openai-responses", baseUrl: `https://token.${domain}/v1`, auth: "api_key",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false } }, { id: "responsesWrapFreeformTools" }] },
    keyUrl: `${platform}/console/keys`,
    sources: [mainland ? `${platform}/docs.html` : `${platform}/docs`,
      mainland ? `${platform}/token-plan.html` : `https://www.${domain}/token-plan`],
    verifiedOn: "2026-12-01", keywords: ["sensenova", "商汤", "日日新", "token plan"],
  };
}

export const languageModelProviderPresets: readonly LanguageModelProviderPreset[] = [
  {
    id: "chatgpt", name: "ChatGPT", iconId: "openai", billing: "subscription",
    connection: { fixedFields: [...baseFixedFields, "oauthProvider"], protocol: "openai-responses", transport: "websocket-preferred", baseUrl: "https://api.openai.com/v1",
      auth: "oauth", oauthProvider: "chatgpt", compatibility: [{ id: "systemMessageInMessages", value: { role: "developer" } }] },
    sources: ["https://developers.openai.com/siwc/token-sharing-open-source",
      "https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations"], verifiedOn: "2026-12-21",
  },
  {
    id: "openai", name: "OpenAI", iconId: "openai", billing: "usage",
    connection: { fixedFields: baseFixedFields, protocol: "openai-responses", transport: "websocket-preferred", baseUrl: "https://api.openai.com/v1", auth: "api_key", compaction: "native",
      compatibility: [{ id: "systemMessageInMessages", value: { role: "developer" } }], usage: "openai" },
    keyUrl: "https://platform.openai.com/api-keys",
    sources: ["https://developers.openai.com/api/docs/guides/reasoning", "https://developers.openai.com/api/docs/guides/websocket-mode/"],
    verifiedOn: "2026-12-21", keywords: ["gpt", "chatgpt"],
  },
  {
    id: "anthropic", name: "Anthropic", iconId: "anthropic", billing: "usage",
    connection: { fixedFields: baseFixedFields, protocol: "anthropic", baseUrl: "https://api.anthropic.com/v1", auth: "api_key", compaction: "native",
      compatibility: [{ id: "messagesPromptCaching" }], usage: "anthropic" },
    keyUrl: "https://platform.claude.com/settings/keys",
    sources: ["https://platform.claude.com/docs/en/api/overview", "https://platform.claude.com/docs/en/build-with-claude/thinking-tool-workflows"],
    verifiedOn: "2026-10-14", keywords: ["claude"],
  },
  {
    id: "deepseek", name: "DeepSeek", iconId: "deepseek", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.deepseek.com", auth: "api_key",
      compatibility: [{ id: "responsesWrapFreeformTools" }], usage: "deepseek" },
    keyUrl: "https://platform.deepseek.com/api_keys",
    sources: ["https://api-docs.deepseek.com/guides/responses_api"],
    verifiedOn: "2026-10-14", keywords: ["深度求索"],
  },
  {
    id: "stepfun", name: "StepFun", iconId: "stepfun", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.stepfun.com/v1", auth: "api_key", usage: "stepfun",
      compatibility: [{ id: "responsesReasoning", value: { content: "object", encryptedContent: false, summary: false } }] },
    keyUrl: "https://platform.stepfun.com/interface-key",
    sources: ["https://platform.stepfun.com/docs/zh/api-reference/responses/responses-create", "https://platform.stepfun.com/docs/zh/api-reference/accounts/get"],
    verifiedOn: "2026-12-01", keywords: ["stepfun", "阶跃星辰"],
  },
  {
    id: "stepfun-plan", name: "StepFun", iconId: "stepfun", billing: "subscription", plan: "Step Plan",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.stepfun.com/step_plan/v1", auth: "api_key", usage: "stepfun-plan",
      compatibility: [{ id: "responsesReasoning", value: { content: "object", encryptedContent: false, summary: false } }] },
    keyUrl: "https://platform.stepfun.com/interface-key",
    sources: ["https://platform.stepfun.com/docs/zh/step-plan/integrations/codex", "https://platform.stepfun.com/docs/zh/step-plan/usage"],
    verifiedOn: "2026-12-01", keywords: ["stepfun", "阶跃星辰", "step plan", "token plan"],
  },
  arkPreset(),
  arkPreset("Agent Plan"),
  arkPreset("Coding Plan"),
  bailianPreset("beijing"),
  bailianPreset("singapore"),
  bailianPreset("token"),
  bailianPreset("coding"),
  siliconFlowPreset(true),
  siliconFlowPreset(false),
  unisoundPreset("usage"),
  unisoundPreset("subscription"),
  senseNovaPlanPreset(true),
  senseNovaPlanPreset(false),
  {
    id: "mimo", name: "Xiaomi MiMo", iconId: "xiaomimimo", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.xiaomimimo.com/v1", auth: "api_key", usage: "mimo",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }, { id: "responsesWrapFreeformTools" }] },
    keyUrl: "https://platform.xiaomimimo.com/#/console/api-keys",
    sources: ["https://mimo.mi.com/docs/zh-CN/api/chat/responses", "https://mimo.mi.com/docs/zh-CN/api/asset/balance-get"],
    verifiedOn: "2026-12-01", keywords: ["mimo", "xiaomi", "小米"],
  },
  {
    id: "mimo-plan", name: "Xiaomi MiMo", iconId: "xiaomimimo", billing: "subscription", plan: "Token Plan",
    connection: { fixedFields: fixedFields.filter(field => field !== "baseUrl"),
      protocol: "openai-responses", baseUrl: "https://token-plan-cn.xiaomimimo.com/v1", auth: "api_key", usage: "mimo-plan",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }, { id: "responsesWrapFreeformTools" }] },
    keyUrl: "https://platform.xiaomimimo.com/#/console/plan-manage",
    sources: ["https://mimo.mi.com/docs/zh-CN/tokenplan/integration/codex-configuration", "https://mimo.mi.com/docs/zh-CN/tokenplan/quick-access",
      "https://mimo.mi.com/docs/zh-CN/api/asset/credits-get"],
    verifiedOn: "2026-12-01", keywords: ["mimo", "xiaomi", "小米", "token plan"],
  },
  {
    id: "x-subscription", name: "xAI", iconId: "xai", billing: "subscription", plan: usageMessages.xSubscription,
    connection: { fixedFields: [...baseFixedFields, "oauthProvider"], protocol: "openai-responses", transport: "websocket-preferred",
      baseUrl: "https://api.x.ai/v1", auth: "oauth", oauthProvider: "xai", compatibility: [], usage: "x-subscription" },
    sources: ["https://docs.x.ai/x-subscription/overview", "https://auth.x.ai/.well-known/openid-configuration",
      "https://docs.x.ai/developers/advanced-api-usage/websocket-mode", "https://docs.x.ai/developers/advanced-api-usage/context-compaction",
      "https://github.com/earendil-works/pi/blob/main/packages/ai/src/providers/xai.ts",
      "https://github.com/earendil-works/pi/blob/main/packages/ai/src/auth/oauth/xai.ts",
      "https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-shell/src/extensions/billing.rs"],
    verifiedOn: "2027-01-01", keywords: ["grok", "supergrok", "x premium", "the x subscription"],
  },
  {
    id: "xai", name: "xAI", iconId: "xai", billing: "usage",
    connection: { fixedFields: baseFixedFields, protocol: "openai-responses", transport: "websocket-preferred",
      baseUrl: "https://api.x.ai/v1", auth: "api_key", compatibility: [], usage: "xai" },
    keyUrl: "https://console.x.ai/team/default/api-keys",
    sources: ["https://docs.x.ai/developers/rest-api-reference/inference/responses", "https://docs.x.ai/developers/model-capabilities/text/reasoning",
      "https://docs.x.ai/developers/advanced-api-usage/websocket-mode", "https://docs.x.ai/developers/advanced-api-usage/context-compaction"],
    verifiedOn: "2027-01-01", keywords: ["grok"],
  },
  {
    id: "meta", name: "Meta Model API", iconId: "meta", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.meta.ai/v1", auth: "api_key", compatibility: [] },
    keyUrl: "https://dev.meta.ai/",
    sources: ["https://dev.meta.ai/docs/quickstart", "https://dev.meta.ai/docs/protocols/responses", "https://dev.meta.ai/docs/tool-calling"],
    verifiedOn: "2026-12-01", keywords: ["meta", "muse", "spark", "wonder", "ember"],
  },
  {
    id: "openrouter", name: "OpenRouter", iconId: "openrouter", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://openrouter.ai/api/v1", auth: "api_key", compatibility: [], usage: "openrouter" },
    keyUrl: "https://openrouter.ai/settings/keys",
    sources: ["https://openrouter.ai/docs/api/reference/responses/overview", "https://openrouter.ai/docs/api/api-reference/responses/create-a-response"],
    verifiedOn: "2026-10-15", keywords: ["router", "aggregator"],
  },
  {
    id: "zenmux", name: "ZenMux", iconId: "zenmux", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://zenmux.ai/api/v1", auth: "api_key", compatibility: [] },
    keyUrl: "https://zenmux.ai/platform/pay-as-you-go",
    sources: ["https://zenmux.ai/docs/guide/quickstart.html", "https://zenmux.ai/docs/api/openai/openai-responses.html"],
    verifiedOn: "2026-11-26", keywords: ["zenmux", "zen mux", "aggregator"],
  },
  {
    id: "kilo-gateway", name: "Kilo Gateway", iconId: "kilocode", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://ai-gateway.kilo.ai/api/v1", auth: "api_key",
      compatibility: [{ id: "responsesOmitStoredItems" }], usage: "kilo-gateway" },
    keyUrl: "https://app.kilo.ai/profile",
    sources: ["https://kilo.ai/docs/gateway/authentication", "https://github.com/Kilo-Org/kilocode/tree/main/packages/kilo-gateway/src"],
    verifiedOn: "2026-11-26", keywords: ["kilo code", "kilocode", "aggregator"],
  },
  {
    id: "mistral", name: "Mistral", iconId: "mistral", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.mistral.ai/v1", auth: "api_key",
      compatibility: [{ id: "responsesReasoning", value: { content: "object", encryptedContent: false, summary: false, requireInputSummary: true } }] },
    keyUrl: "https://console.mistral.ai/api-keys",
    sources: ["https://docs.mistral.ai/inference/conversations/responses", "https://docs.mistral.ai/api/endpoint/responses"],
    verifiedOn: "2026-11-26", keywords: ["mistral ai", "codestral", "devstral", "studio"],
  },
  {
    id: "together", name: "Together AI", iconId: "together", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.together.ai/v1", auth: "api_key",
      compatibility: [
        { id: "responsesReasoning", value: { encryptedContent: false, summary: false } },
        { id: "customThinkingLevels", value: { max: "xhigh" } },
      ] },
    keyUrl: "https://api.together.ai/settings/projects/~current/api-keys",
    sources: ["https://docs.together.ai/docs/inference/responses-api"],
    verifiedOn: "2026-11-04", keywords: ["togetherai", "aggregator", "glm"],
  },
  {
    id: "fireworks", name: "Fireworks AI", iconId: "fireworks", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.fireworks.ai/inference/v1", auth: "api_key",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://app.fireworks.ai/settings/users/api-keys",
    sources: ["https://docs.fireworks.ai/guides/response-api"],
    verifiedOn: "2026-11-04", keywords: ["fireworksai", "aggregator"],
  },
  {
    id: "huggingface", name: "Hugging Face", iconId: "huggingface", billing: "usage",
    connection: { fixedFields: [...fixedFields.filter(field => field !== "auth"), "oauthProvider"],
      protocol: "openai-responses", baseUrl: "https://router.huggingface.co/v1", auth: "api_key", oauthProvider: "huggingface",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://huggingface.co/settings/tokens",
    sources: ["https://huggingface.co/docs/inference-providers/en/guides/responses-api", "https://huggingface.co/docs/hub/en/oauth"],
    verifiedOn: "2026-11-04", keywords: ["hf", "inference providers", "aggregator"],
  },
  {
    id: "opencode", name: "OpenCode Console", iconId: "opencode", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", transport: "websocket-preferred",
      baseUrl: "https://opencode.ai/inference/openai/v1", auth: "api_key",
      compatibility: [{ id: "affinityHeader", value: { header: "x-opencode-session" } }] },
    keyUrl: "https://opencode.ai/console",
    sources: ["https://opencode.ai/docs/zen/", "https://opencode.ai/docs/console/api/inference",
      "https://opencode.ai/docs/console/api/responses-websocket"],
    verifiedOn: "2026-12-21", keywords: ["opencode", "zen", "console"],
  },
  {
    id: "opencode-plan", name: "OpenCode Go", iconId: "opencode", billing: "subscription",
    connection: { fixedFields, protocol: "openai-responses", transport: "websocket-preferred",
      baseUrl: "https://opencode.ai/inference/go/openai/v1", auth: "api_key", usage: "opencode-plan",
      compatibility: [{ id: "affinityHeader", value: { header: "x-opencode-session" } }] },
    keyUrl: "https://opencode.ai/console",
    sources: ["https://opencode.ai/docs/go/", "https://opencode.ai/docs/console/api/responses-websocket"],
    verifiedOn: "2026-12-21", keywords: ["opencode", "go", "go plus", "console"],
  },
  commandCodePreset("commandcode", "usage", "openai-responses"),
  commandCodePreset("commandcode-anthropic", "usage", "anthropic"),
  commandCodePreset("commandcode-plan", "subscription", "openai-responses"),
  commandCodePreset("commandcode-plan-anthropic", "subscription", "anthropic"),
  {
    id: "charm-hyper", name: "Charm Hyper", billing: "usage",
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://hyper.charm.land/v1", auth: "api_key", compatibility: [], usage: "charm-hyper" },
    keyUrl: "https://hyper.charm.land/app/api-keys",
    sources: ["https://hyper.charm.land/docs/coding-agents/codex.md", "https://hyper.charm.land/docs/api/credits.md"],
    verifiedOn: "2026-11-26", keywords: ["hyper", "charmbracelet", "crush", "prism"],
  },
  miniMaxPreset(true, "usage"),
  miniMaxPreset(false, "usage"),
  miniMaxPreset(true, "subscription"),
  miniMaxPreset(false, "subscription"),
  {
    id: "kimi-cn", name: "Kimi", iconId: "kimi", billing: "usage", region: presetMessages.mainlandChina,
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.moonshot.cn/v1", auth: "api_key", usage: "kimi-cn",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://platform.kimi.com/console/api-keys",
    sources: ["https://platform.kimi.com/docs/api/overview", "https://platform.kimi.com/docs/api/responses"],
    verifiedOn: "2026-10-15", keywords: ["moonshot", "月之暗面"],
  },
  {
    id: "kimi", name: "Kimi", iconId: "kimi", billing: "usage", region: presetMessages.international,
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.moonshot.ai/v1", auth: "api_key", usage: "kimi",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://platform.kimi.ai/console/api-keys",
    sources: ["https://platform.kimi.ai/docs/api/overview", "https://platform.kimi.ai/docs/api/responses"],
    verifiedOn: "2026-10-15", keywords: ["moonshot", "月之暗面"],
  },
  {
    id: "kimi-plan-cn", name: "Kimi Code", iconId: "kimi", billing: "subscription", region: presetMessages.mainlandChina,
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.kimi.com/coding/v1", auth: "api_key", usage: "kimi-plan",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://www.kimi.com/code/console",
    sources: ["https://www.kimi.com/code/docs/third-party-tools/codex.html", "https://www.kimi.com/code/docs/kimi-code/community-guidelines.html"],
    verifiedOn: "2026-10-15", keywords: ["moonshot", "月之暗面", "coding"],
  },
  {
    id: "kimi-plan", name: "Kimi Code", iconId: "kimi", billing: "subscription", region: presetMessages.international,
    connection: { fixedFields, protocol: "openai-responses", baseUrl: "https://api.kimi.ai/coding/v1", auth: "api_key", usage: "kimi-plan",
      compatibility: [{ id: "responsesReasoning", value: { encryptedContent: false, summary: false } }] },
    keyUrl: "https://www.kimi.com/code/console",
    sources: ["https://www.kimi.com/code/docs/en/third-party-tools/codex.html", "https://www.kimi.com/code/docs/en/kimi-code/community-guidelines.html"],
    verifiedOn: "2026-10-15", keywords: ["moonshot", "月之暗面", "coding"],
  },
  {
    id: "zai-cn", name: "Zhipu AI", iconId: "zai", billing: "usage", region: presetMessages.mainlandChina,
    connection: zaiResponses("https://open.bigmodel.cn/api/v1"),
    keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    sources: ["https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3", "https://docs.bigmodel.cn/api-reference/response/创建-response"],
    verifiedOn: "2026-10-15", keywords: ["z.ai", "zai", "glm", "bigmodel", "智谱"],
  },
  {
    id: "zai", name: "Z.ai", iconId: "zai", billing: "usage", region: presetMessages.international,
    connection: zaiResponses("https://api.z.ai/api/v1"),
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    sources: ["https://docs.z.ai/guides/llm/glm-5.3", "https://docs.bigmodel.cn/api-reference/response/创建-response"],
    verifiedOn: "2026-10-15", keywords: ["zai", "glm", "zhipu", "智谱"],
  },
  {
    id: "zai-plan-cn", name: "Zhipu AI", iconId: "zai", billing: "subscription", region: presetMessages.mainlandChina,
    connection: { ...zaiResponses("https://open.bigmodel.cn/api/v1"), usage: "zai-plan-cn" },
    keyUrl: "https://bigmodel.cn/coding-plan/personal/overview",
    sources: ["https://docs.bigmodel.cn/cn/coding-plan/tool/codex", "https://docs.bigmodel.cn/api-reference/response/创建-response"],
    verifiedOn: "2026-10-15", keywords: ["z.ai", "zai", "glm", "bigmodel", "智谱"],
  },
  {
    id: "zai-plan", name: "Z.ai", iconId: "zai", billing: "subscription", region: presetMessages.international,
    connection: { ...zaiResponses("https://api.z.ai/api/v1"), usage: "zai-plan" },
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    sources: ["https://docs.z.ai/devpack/tool/codex", "https://docs.z.ai/devpack/usage-policy", "https://docs.bigmodel.cn/api-reference/response/创建-response"],
    verifiedOn: "2026-10-15", keywords: ["zai", "glm", "zhipu", "智谱"],
  },
];
