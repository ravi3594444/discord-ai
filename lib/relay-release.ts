export function relayRelease(): string | null {
  return process.env.RELAY_RELEASE_ID || process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || null;
}
