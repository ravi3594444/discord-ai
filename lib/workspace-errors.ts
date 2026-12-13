// Only these fixed descriptions may reach the browser. Provider responses can
// contain private URLs, credentials, and workspace data.
const messages = {
  WORKER_URL: 'Relay needs a valid storage service URL.',
  WORKER_SECRET: 'Relay’s storage credential is missing or invalid.',
  WORKSPACE_KEY: 'Relay’s workspace key has an invalid format.',
  WORKER_AUTH: 'The storage service rejected Relay’s credential.',
  WORKER_ACCESS: 'Access to the storage service was blocked.',
  WORKER_ROUTE: 'Relay couldn’t find the workspace service at the configured address.',
  WORKER_NETWORK: 'Relay couldn’t reach the storage service.',
  WORKER_TIMEOUT: 'The storage service took too long to respond.',
  WORKER_READ: 'The storage service couldn’t load your workspace.',
  WORKER_WRITE: 'The storage service couldn’t save your workspace.',
  WORKER_RESPONSE: 'Relay received an unexpected response from the storage service.',
  FIREBASE_UNAVAILABLE: 'Relay couldn’t reach the sign-in service.',
  WORKSPACE_ERROR: 'Relay couldn’t process the workspace request.',
};

export type WorkspaceErrorCode = keyof typeof messages;

export class WorkspaceServiceError extends Error {
  constructor(readonly code: WorkspaceErrorCode, readonly upstreamStatus?: number) {
    super(code);
  }
}

export function workspaceErrorNotice(code: string | null) {
  return code && Object.hasOwn(messages, code)
    ? messages[code as WorkspaceErrorCode] + ' (' + code + ')'
    : null;
}
