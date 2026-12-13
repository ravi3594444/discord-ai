import { randomBytes } from 'node:crypto';
import { hashSecret, safeEqualString } from './a2a-security';

export const LEGACY_WORKSPACE = 'legacy';

export interface WorkspaceScope {
  id: string;
  owner?: boolean;
  confirmBeforeCreate?: () => Promise<boolean>;
}

export function legacyWorkspaceConfigured(): boolean {
  return Boolean(process.env.RELAY_WORKSPACE_OWNER_UID &&
    /^[a-zA-Z0-9_-]{24,128}$/.test(process.env.RELAY_INVITE_CODE?.trim() ?? ''));
}

export function workspaceForUser(uid: string): string {
  if (legacyWorkspaceConfigured() && uid === process.env.RELAY_WORKSPACE_OWNER_UID) {
    return LEGACY_WORKSPACE;
  }
  return hashSecret('relay-workspace:' + uid).slice(0, 32);
}

export function validWorkspaceId(id: string): boolean {
  return /^[a-f0-9]{32}$/.test(id) ||
    (id === LEGACY_WORKSPACE && legacyWorkspaceConfigured());
}

export function createWorkspaceInvite(workspaceId: string): string {
  return `rly_inv_${workspaceId}_${randomBytes(24).toString('hex')}`;
}

export function workspaceForInvite(invite: string): string | undefined {
  const match = /^rly_inv_([a-f0-9]{32}|legacy)_[a-f0-9]{48}$/.exec(invite);
  if (match && validWorkspaceId(match[1])) return match[1];
  const legacyInvite = process.env.RELAY_INVITE_CODE?.trim();
  if (legacyInvite && legacyWorkspaceConfigured() && safeEqualString(invite, legacyInvite)) {
    return LEGACY_WORKSPACE;
  }
}

export function workspaceForAgentToken(token: string): string | undefined {
  const match = /^rly_ag_([a-f0-9]{32})_[a-f0-9]{48}$/.exec(token);
  if (match) return match[1];
  if (legacyWorkspaceConfigured() && /^rly_ag_[a-f0-9]{48}$/.test(token)) {
    return LEGACY_WORKSPACE;
  }
}
