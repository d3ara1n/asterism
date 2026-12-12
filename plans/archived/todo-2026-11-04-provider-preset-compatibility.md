# Provider presets awaiting compatibility support

Filed on 2026-11-04. Status: completed on 2026-12-13 for the revised scope.

## Disposition

The user excluded NVIDIA hosted APIs and approved explicit compatibility extensions. The builtin catalog covers the other eight providers. Volcano Ark has three Responses connections (usage, Agent Plan, Coding Plan). Alibaba Model Studio has three Responses connections (Beijing, Singapore, Singapore Token Plan) and a Chat connection for international Coding Plan. SiliconFlow has mainland China and international Chat connections. Model-specific flags such as `tool_stream` are not provider-wide defaults.

The host supports optional Responses reasoning IDs and completed input status, adjacent call results, Chat reasoning controls and replay, and additive fixed request fields. Local SDK transport tests exercised reversed parallel results, native reasoning data, Chat deltas and replay, and request field conflicts. No authenticated endpoint checks were made. In particular, the adjacency transform follows the published contract; its necessity on live parallel requests was not measured. The remaining sections preserve the investigation and its original constraints.

The requested provider batch comprises Alibaba Model Studio, Volcano Ark, MiniMax, Mistral, SiliconFlow, Together AI, Fireworks AI, Hugging Face Inference Providers, and NVIDIA hosted APIs. Google Gemini and Baidu Qianfan are excluded by user decision. Prefer Responses when the existing protocol and compatibility catalog can express the provider's documented contracts. Do not extend the catalog or introduce provider-specific runtime branches as part of preset maintenance.

## Coverage in the builtin catalog (2026-12-03)

Five of the nine requested providers have Responses presets: Together AI, Fireworks AI, Hugging Face, Mistral, and MiniMax. Mistral selects object-shaped reasoning content and requires a history summary field even when empty. MiniMax covers mainland China and international endpoints, each with pay-as-you-go and M Plan variants. See the [builtin preset declarations](../../packages/builtin/src/providers/presets.ts) for the selected compatibility options and provider sources. Catalog coverage is not an authenticated test of every model.

Four providers remain: Alibaba Model Studio, Volcano Ark, SiliconFlow, and NVIDIA hosted APIs. The notes below identify the contracts to verify, not observed endpoint rejections. Documentation omissions alone do not establish incompatibility.

## Alibaba Model Studio / Bailian

Candidate Responses base URLs:

| Product / region | Base URL |
| --- | --- |
| Pay-as-you-go, Beijing | `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| Pay-as-you-go, Singapore | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` |
| Token Plan, Singapore | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |

The Responses reference requires a replayed reasoning item's original `id` and `summary`. The current encoder drops the ID when no encrypted content exists. It also requires `function_call_output` to immediately follow the matching `function_call`; the current host preserves reasoning, calls, and results in historical order, including batches of multiple calls followed by results. The empty-summary option does not preserve plaintext IDs or change call/result ordering.

Before adding presets, establish whether a lossless ID-preservation option and a request-only call/result ordering transform are needed. Preserve recorded history and tool-result identity. Confirm any ordering requirement against a multi-call request rather than changing the common encoder for a single provider.

The international Coding Plan uses `https://coding-intl.dashscope.aliyuncs.com/v1` and explicitly does not support Responses. A Chat preset also needs model-specific investigation: documented Qwen tool flows can require reasoning replay, and some GLM models require `tool_stream: true`. These are separate from the Token Plan and cannot be inferred from the brand.

Sources:

- https://www.alibabacloud.com/help/en/model-studio/base-url
- https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-responses
- https://www.alibabacloud.com/help/en/model-studio/compatibility-with-openai-responses-api
- https://www.alibabacloud.com/help/en/model-studio/codex
- https://www.alibabacloud.com/help/en/model-studio/qwen-function-calling

## Volcano Ark

The products have distinct base URLs and must have separate presets when compatibility is covered:

| Product | Responses base URL |
| --- | --- |
| Pay-as-you-go | `https://ark.cn-beijing.volces.com/api/v3` |
| Agent Plan | `https://ark.cn-beijing.volces.com/api/plan/v3` |
| Coding Plan | `https://ark.cn-beijing.volces.com/api/coding/v3` |

Both plan-specific Codex guides explicitly configure `wire_api = "responses"`. Their dedicated credentials and endpoints must remain separate from pay-as-you-go access.

The Responses reference marks reasoning input `status` as required. The current encoder reconstructs reasoning items without that field, including encrypted items. Its encrypted replay already preserves the original ID and ciphertext, but its plaintext/summary replay drops the original ID. Ark's agent guide requires the original reasoning ID with encrypted replay and preservation of all items in order after the latest user message.

Investigate a request-only status encoding option and confirm the replay rules for both plaintext and encrypted models. Keep the original ID/ciphertext pairing. Do not substitute summary text for encrypted reasoning. The existing `systemMessageInMessages` pack can express a system message in `input`; Ark documents that `instructions` prevents cache use. That placement pack alone does not cover the reasoning-item gap.

Sources:

- https://ark.volcengine.com/region:cn-beijing/docs/base-url-and-authentication
- https://ark.volcengine.com/region:cn-beijing/docs/agent-plan-personal-codex
- https://ark.volcengine.com/region:cn-beijing/docs/coding-plan-personal-ai-codex
- https://ark.volcengine.com/region:cn-beijing/docs/create-model-responses-api
- https://docs.volcengine.com/docs/ark/agent-model-invocation-practice?lang=zh

## SiliconFlow

The international Chat base URL is `https://api.siliconflow.com/v1`. Verify the China endpoint separately when implementing its preset.

The interleaved-thinking guide requires DeepSeek V3.2 and GLM-4.7 tool conversations to preserve `reasoning_content` exactly and send it back unchanged. The Chat reference additionally requires `enable_thinking: false` for DeepSeek V3.1 function calling. The former needs reasoning decode/replay support; the latter needs a model-specific request-field contract. Neither is covered by the current packs. The documented R1 behavior that omits prior reasoning is a separate model contract.

Sources:

- https://docs.siliconflow.com/en/userguide/guides/interleaved-thinking
- https://docs.siliconflow.com/en/api-reference/chat-completions/chat-completions

## NVIDIA hosted API

Candidate hosted Chat base URL: `https://integrate.api.nvidia.com/v1`.

The hosted model catalog has model-specific reasoning output and control fields. The current OpenAI Chat adapter does not decode/replay vendor reasoning fields, and the catalog cannot express `chat_template_kwargs` controls. Establish the contracts of the actual hosted models before adding a reasoning-capable preset.

Downloaded NIM and local vLLM examples are not evidence that the hosted API requires the same fields. In particular, do not promote local Nemotron `force_nonempty_content` or thinking-budget examples into a universal hosted requirement. A mandatory hosted replay rule and a hosted Responses endpoint were not established by this investigation.

Sources:

- https://docs.api.nvidia.com/nim/reference/llm-overview
- https://docs.api.nvidia.com/nim/reference/moonshotai-kimi-k2-thinking
- https://docs.api.nvidia.com/nim/reference/nvidia-nemotron-3-super-120b-a12b

## Follow-up acceptance

When a concrete model compatibility request is taken up, combine overlapping needs from these candidates into explicitly selected catalog options. Keep provider-neutral history, protocol behavior, and persisted formats intact. Decide any lossy transform separately; do not add arbitrary JSON patching or endpoint-name inference.

Validate each new transform at its owning boundary with independent expected request/replay shapes. Then add only the presets whose documented requirements it covers, with official source URLs and the actual verification date. Authenticated checks need a separately authorized credential and isolated conversation; none were made during this investigation.
