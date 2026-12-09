# Offer resource creation to Agents

A plugin can make its resource available through builtin's model-facing creation mechanism without adopting the Agent's lifecycle or giving up ownership of the resource. The resource plugin still defines what the object means, what state it owns, and how it behaves.

## Reuse creation meaning

Build on the original public creation contract rather than creating a parallel initialization path. Give the Agent the choices that express the user's intent; adapt them when the domain needs a different representation or can derive remaining values. For example, a short note can be enough input to create a titled document.

Keep that adaptation explainable. It should translate intent into the same domain creation operation, not bypass validation or hide unrelated effects. Descriptions and schemas should make the resulting object's purpose understandable without a manual recipe. When a creation contract accepts empty input under both its input schema and the underlying creation schema, the paradigm can also offer it as a parameterless quick-assembly action (such as from the workbench home screen) and prepare its defaults through the shared creation entry before attaching links.

## Choose relationships explicitly

Creation and linking are separate decisions. A new resource does not inherit every link or capability of its creator. Choose the initial links that make it useful from the resources visible to the invoking request.

A link from the new object to the Agent and a link from the Agent to the new object are independent. A document may need only to be readable; a communication resource may also need a route back to its creator. Choose the reverse relationship for that purpose rather than treating mutual visibility as an automatic consequence of creation.
