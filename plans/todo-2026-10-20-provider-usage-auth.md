# Provider account usage follow-up

Filed on 2026-10-20. OAuth is integrated for ChatGPT and Hugging Face. Further account queries are demand-driven, not prerequisites for authentication or SDK delivery.

## Kimi Code quotas and wallet

The [Kimi Code usage adapter](../packages/builtin/src/providers/kimi.ts) displays the limits returned by `/coding/v1/usages` in plan units. The window length identifies when a limit applies, not what one unit buys. Do not label these counts as requests, tokens, or money without a provider contract.

A recharge-wallet balance is a separate proposed view. Before adding it, identify a supported balance field, its currency or credit denomination, and its scale (for example, major versus minor currency units). A plan quota is not evidence of a wallet balance.

For each additional account query, verify the actual product, credential scope, and unit semantics before exposing the value. No further provider has an assigned integration order.
