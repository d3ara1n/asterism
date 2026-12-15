const safeOAuthCodes = new Set([
  "access_denied", "interaction_required", "invalid_client", "invalid_grant", "invalid_request", "invalid_scope",
  "login_required", "server_error", "temporarily_unavailable", "unauthorized_client", "unsupported_grant_type",
  "unsupported_response_type",
]);

/** Provider response text and unrecognized codes may contain credentials. Log only allowlisted fields. */
export function reportOAuthFailure(source: string, stage: string, { status, code }: { status?: number; code?: string | null } = {}) {
  console.warn(`${source} OAuth failed: stage=${stage}${status === undefined ? "" : ` status=${status}`}${code && safeOAuthCodes.has(code) ? ` code=${code}` : ""}`);
}
