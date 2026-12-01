# Native model web search

Filed on 2026-12-01. Status: deferred. Keep the existing Web resource and search provider routing unchanged.

## Why defer

Native web search lets a model search and answer within one inference request. An opt-in request setting is plausible, but a shared request declaration does not establish a shared response contract. OpenAI documents `web_search_call.action.sources` and text `url_citation` annotations. Zhipu documents `action.source` and a separate `result` array with open-ended items. These fields are not established aliases: consulted URLs, returned search results, and citations attached to answer text are different facts. Public schemas do not establish what a particular endpoint actually streams.

The user verified that the Zhipu Coding Plan Responses endpoint accepts `glm-5.4-web` with `web_search`, and reported a working `grok-4.7` search combination. These observations establish working configurations, not response fixtures or provider-wide support.

## Conditions for reconsideration

- Use sanitized streaming samples from at least two independent implementations of the same wire protocol to establish a useful shared contract. Keep observed search activity, returned sources, and answer citations distinct; do not synthesize one from another when absent. Recognize validated response shapes independently of whether the request opted in, without dispatching provider-executed actions as local tool calls.
- A compatibility pack must describe a named wire behavior reusable across providers. It may opt the selected model into a shared request mechanism, but must not choose another model or specify how to traverse arbitrary output fields. If differing shapes turn out to encode the same fact, recognize those shapes in the protocol decoder. If only a subset is shared, consider it only if that subset is useful on its own.
- Do not introduce provider-named packs, dispatch by provider name, base URL, or model ID, or build a response-field mapping language. If useful support needs those mechanisms, leave the feature deferred. Do not add a top-level tool or implicit fallback to Web search as part of this work.

## References

- [OpenAI web search guide](https://developers.openai.com/api/docs/guides/tools-web-search)
- [Zhipu Responses schema](https://docs.bigmodel.cn/api-reference/response/%E5%88%9B%E5%BB%BA-response)
- [xAI web search guide](https://docs.x.ai/developers/tools/web-search)
