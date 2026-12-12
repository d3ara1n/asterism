# Provider account usage follow-up

Filed on 2026-10-20. OAuth is integrated for ChatGPT and Hugging Face. Further account queries are demand-driven, not prerequisites for authentication or SDK delivery.

## Kimi Code quotas and wallet

The [Kimi Code usage adapter](../../packages/builtin/src/providers/kimi.ts) displays the limits returned by `/coding/v1/usages` in plan units. The window length identifies when a limit applies, not what one unit buys. Do not label these counts as requests, tokens, or money without a provider contract.

Closed without adding the booster wallet. An empty backup wallet does not prevent requests covered by the plan, but the shared availability rules treat a zero balance as exhausted. The [official CLI](https://github.com/MoonshotAI/kimi-code/blob/main/packages/oauth/src/managed-usage.ts) reads the wallet balance and currency under OAuth. Wallet availability with an API key was not verified.

For each additional account query, verify the actual product, credential scope, and unit semantics before exposing the value. No further provider has an assigned integration order.
