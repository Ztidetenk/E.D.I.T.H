/**
 * Environment for every `claude` we start. Anything that Claude Code ranks
 * above the machine's /login credentials is removed, so a run can only use
 * the subscription. See https://code.claude.com/docs/en/authentication
 */
const BLOCKED = [
  // API keys, bearer tokens, base URLs, custom headers, profiles, federation.
  /^ANTHROPIC_/i,
  // Cloud providers: Bedrock, Vertex, Foundry, Mantle, AWS, Google Cloud, gateways.
  /^CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY|MANTLE|GATEWAY|ANTHROPIC)/i,
  /^AWS_BEARER_TOKEN_BEDROCK$/i,
  // Tokens that would replace the /login session.
  /^CLAUDE_CODE_OAUTH_/i,
  // The environment form of --bare, which ignores the login.
  /^CLAUDE_CODE_SIMPLE$/i,
  // Left over when the server itself was started from inside Claude Code.
  /^CLAUDECODE$/i,
  /^CLAUDE_CODE_(ENTRYPOINT|CHILD_SESSION|SESSION_ID|PROVIDER_MANAGED_BY_HOST|MESSAGING_SOCKET|MESSAGING_TOKEN)$/i,
];

/** `extra` is merged first, so it cannot bring a credential back. */
export function childEnv(
  extra: NodeJS.ProcessEnv = {},
  base: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...base, ...extra })) {
    if (value !== undefined && !BLOCKED.some((pattern) => pattern.test(name))) env[name] = value;
  }
  return env;
}
