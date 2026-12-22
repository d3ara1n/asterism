# Diagnose problems and recover deliberately

Start with the failed operation and the evidence it provides. A model connection, a resource integration, a plugin interface, and the underlying file or service are different places for a failure to occur. Changing unrelated settings can hide the original problem without explaining it.

## Separate availability from capability

When an Agent cannot use something, distinguish whether it has the intended resource, whether that resource offers the needed capability, and whether the operation itself failed. A visible card or a path mentioned in conversation is not proof of usable access.

A report from another Agent is evidence of what it observed, not direct access to the underlying material. If verification matters, inspect the current file or service through an appropriate resource. Likewise, historical data can remain readable when the plugin that made it is unavailable; saved records do not prove that its live capabilities are running.

## Distinguish request preparation from service failures

For a model failure, identify the connection and request that failed before changing the model choice. Authentication, account availability, unsupported input, and transport failures call for different remedies. An account balance display or a successful earlier test cannot explain every failed request.

Enabling a model input tells Asterism to send eligible attachments. It does not guarantee the service accepts them. For example, Responses connections send eligible MP3 and WAV recordings in user messages as `input_audio` and inline video as `input_video`. A service that accepts only generic files or requires video references may reject these formats.

If a service rejects an attachment, Asterism does not remove it and continue. The same attachment can affect later requests on that history path. To keep the conversation and send an attachment description instead, disable that input type in the model settings and save. You can also switch to a connection that accepts the file or rewind to before the message that added it and revise the input.

Network behavior can differ between Asterism and an external process. Do not assume that a successful terminal command establishes that an application connection works, or that changing application networking changes every external program's environment.

A running model request keeps the configuration it captured. Assess a changed model connection using a subsequent request rather than interpreting an earlier response as a test of your change.

## Establish what happened before retrying

An interrupted response does not mean that no operation ran. A tool may have changed a file or contacted a service before the surrounding conversation stopped. Cancellation stops ongoing work where supported; it is not a promise to reverse completed effects.

Before repeating work that could create duplicates or overwrite material, inspect the reported outcome and the current target. Retry when you understand what changed and why another attempt could succeed. If the outcome remains uncertain, preserve that uncertainty rather than treating a missing response as proof of failure.

## Match recovery to what it restores

Application recovery concerns application data. It does not automatically restore external directories, reverse service actions, or recover the previous state of an independent process. Read a recovery confirmation in terms of the material it replaces and the work it may leave untouched.

History can explain how the session reached a state, but continuing from an earlier point is not a substitute for restoring resource contents. Keep an independent backup or use the resource's own recovery facilities when the material requires it.

## Preserve useful evidence

Before resetting data, removing a plugin, or replacing a configuration, retain the error, the operation you attempted, and enough context to identify the affected component. Use available diagnostics and logs to narrow the problem. New model diagnostics mask the request’s exact API key or access token with `****`. Older errors, partial echoes from a service and other private information can still be visible. Review copied details and screenshots before sharing them.

A useful problem report distinguishes the intended result, the observed result, and the evidence supporting each. Note relevant recent changes without assuming they caused the failure. This makes it possible to investigate the cause rather than merely reproduce a sequence of guesses.
