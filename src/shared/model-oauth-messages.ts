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
