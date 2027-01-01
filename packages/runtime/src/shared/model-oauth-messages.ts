import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const chatgptOAuthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  callbackUnavailable: { id: "provider.oauth.error.callbackUnavailable", defaultMessage: "Could not open the local sign-in callback." },
  callbackDenied: { id: "provider.oauth.error.callbackDenied", defaultMessage: "ChatGPT authorization was declined. Connect again if you want to grant access." },
  callbackRejected: { id: "provider.oauth.error.callbackRejected", defaultMessage: "OpenAI returned an error instead of authorizing the connection." },
  callbackInvalid: { id: "provider.oauth.error.callbackInvalid", defaultMessage: "OpenAI did not return a valid authorization code or client ID." },
  tokenUnreachable: { id: "provider.oauth.error.tokenUnreachable", defaultMessage: "Asterism could not reach OpenAI’s authorization service. Check the app’s network settings." },
  tokenRejected: { id: "provider.oauth.error.tokenRejected", defaultMessage: "OpenAI rejected the OAuth token request." },
  tokenInvalid: { id: "provider.oauth.error.tokenInvalid", defaultMessage: "OpenAI returned an incomplete or invalid token response." },
  planNotGranted: { id: "provider.oauth.error.planNotGranted", defaultMessage: "This connection was not granted permission to use your ChatGPT plan. Check the selected account and the permissions you approved." },
  identityUnverified: { id: "provider.oauth.error.identityUnverified", defaultMessage: "Asterism could not verify the identity returned by OpenAI." },
  accountMismatch: { id: "provider.oauth.error.accountMismatch", defaultMessage: "The signed-in ChatGPT account does not match this connection." },
}));

export const modelOAuthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  timedOut: { id: "provider.oauth.error.timedOut", defaultMessage: "Authorization timed out. Start a new connection attempt." },
  attemptUnavailable: { id: "provider.oauth.error.attemptUnavailable", defaultMessage: "This authorization attempt is no longer available. Start a new connection attempt." },
  savedCredentialUnreadable: { id: "provider.oauth.error.savedCredentialUnreadable", defaultMessage: "The saved OAuth credential could not be read." },
}));

export const xaiOAuthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  unreachable: { id: "provider.oauth.xai.unreachable", defaultMessage: "Asterism could not reach the xAI authorization service." },
  rejected: { id: "provider.oauth.xai.rejected", defaultMessage: "xAI rejected the authorization request." },
  invalid: { id: "provider.oauth.xai.invalid", defaultMessage: "xAI returned an incomplete or invalid authorization response." },
  denied: { id: "provider.oauth.xai.denied", defaultMessage: "xAI authorization was declined." },
  expired: { id: "provider.oauth.xai.expired", defaultMessage: "The xAI verification code expired. Start a new connection attempt." },
}));

export const huggingFaceOAuthMessages = pluginNamespace("asterism.host").messages("en", defineMessages({
  callbackUnavailable: { id: "provider.oauth.huggingface.callbackUnavailable", defaultMessage: "Could not open the local sign-in callback." },
  callbackDenied: { id: "provider.oauth.huggingface.callbackDenied", defaultMessage: "Hugging Face authorization was declined." },
  callbackRejected: { id: "provider.oauth.huggingface.callbackRejected", defaultMessage: "Hugging Face returned an authorization error." },
  callbackInvalid: { id: "provider.oauth.huggingface.callbackInvalid", defaultMessage: "Hugging Face did not return an authorization code." },
  tokenUnreachable: { id: "provider.oauth.huggingface.tokenUnreachable", defaultMessage: "Asterism could not reach Hugging Face’s authorization service. Check the app’s network settings." },
  tokenRejected: { id: "provider.oauth.huggingface.tokenRejected", defaultMessage: "Hugging Face rejected the OAuth token request." },
  tokenInvalid: { id: "provider.oauth.huggingface.tokenInvalid", defaultMessage: "Hugging Face returned an incomplete or invalid token response." },
  inferenceNotGranted: { id: "provider.oauth.huggingface.inferenceNotGranted", defaultMessage: "This connection was not granted permission to use Hugging Face Inference Providers." },
  expired: { id: "provider.oauth.huggingface.expired", defaultMessage: "Hugging Face authorization expired. Authorize again." },
}));
