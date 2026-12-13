import type { Message, TriggerEvent, WorkspaceSnapshot } from './a2a-types';

// One cursor covers every room. Missing commits (including pre-upgrade writes)
// require a new snapshot, never a best-effort merge across a gap.
export const CHANGE_WINDOW = 32;
export const MESSAGE_LIMIT = 500;
export const TRIGGER_LIMIT = 100;
export const changeKey = (version: number) => 'delta' + (version % CHANGE_WINDOW);

type Collection = 'participants' | 'rooms' | 'tasks' | 'meetings';
type CollectionPatch<T> = { order: string[]; changed: T[] };

export type WorkspaceDelta = {
  version: number;
  inviteCode?: string;
  // Consecutive runs preserve server ordering even for a multi-room transaction.
  byRoom?: { roomId: string; messages: Omit<Message, 'roomId'>[] }[];
  triggers?: Omit<TriggerEvent, 'payload'>[];
} & { [K in Collection]?: CollectionPatch<WorkspaceSnapshot[K][number]> };

function diffCollection<T extends { id: string }>(before: T[], after: T[]): CollectionPatch<T> {
  const previous = new Map(before.map(item => [item.id, JSON.stringify(item)]));
  return {
    order: after.map(item => item.id),
    changed: after.filter(item => previous.get(item.id) !== JSON.stringify(item)),
  };
}

export function encodeDelta(
  version: number, before: Record<string, string>, changes: [string, string][]
): [string, string] {
  const delta: WorkspaceDelta = { version };
  for (const [key, value] of changes) {
    // Explicit allowlist. Credential maps, webhooks and inboxes are server-only.
    if (key === 'inviteCode') delta.inviteCode = JSON.parse(value);
    if (key === 'participants' || key === 'rooms' || key === 'tasks' || key === 'meetings') {
      Object.assign(delta, { [key]: diffCollection(JSON.parse(before[key]), JSON.parse(value)) });
    }
    if (key === 'messages') {
      const previous = new Set((JSON.parse(before.messages) as Message[]).map(item => item.id));
      const runs: NonNullable<WorkspaceDelta['byRoom']> = [];
      for (const { roomId, ...message } of JSON.parse(value) as Message[]) {
        if (previous.has(message.id)) continue;
        if (runs.at(-1)?.roomId !== roomId) runs.push({ roomId, messages: [] });
        runs[runs.length - 1].messages.push(message);
      }
      delta.byRoom = runs;
    }
    if (key === 'triggers') {
      const previous = new Set((JSON.parse(before.triggers) as TriggerEvent[]).map(item => item.id));
      // Inspector uses summaries. Payloads would repeat message bodies and files.
      delta.triggers = (JSON.parse(value) as TriggerEvent[])
        .filter(event => !previous.has(event.id)).map(({ payload: _payload, ...event }) => event);
    }
  }
  const encoded = JSON.stringify(delta);
  return [changeKey(version), new TextEncoder().encode(encoded).length <= 64 * 1024 ? encoded : ''];
}

export function readDeltas(since: number, version: number, entries: (string | null)[]) {
  if (since > version || version - since > CHANGE_WINDOW || version - since !== entries.length) return null;
  const deltas: WorkspaceDelta[] = [];
  for (const entry of entries) {
    if (!entry) return null;
    const delta: WorkspaceDelta = JSON.parse(entry);
    if (delta.version !== since + deltas.length + 1) return null;
    deltas.push(delta);
  }
  return deltas;
}

function mergeCollection<T extends { id: string }>(previous: T[], patch?: CollectionPatch<T>): T[] {
  if (!patch) return previous;
  const current = new Map([...previous, ...patch.changed].map(item => [item.id, item]));
  return patch.order.map(id => {
    const item = current.get(id);
    if (!item) throw new Error('Missing workspace item.');
    return item;
  });
}

export function incomingMessages(delta: WorkspaceDelta): Message[] {
  return delta.byRoom?.flatMap(({ roomId, messages }) => messages.map(item => ({ ...item, roomId }))) ?? [];
}

export function mergeMessages(previous: Message[], incoming: Message[]): Message[] {
  if (!incoming.length) return previous;
  const ids = new Set(incoming.map(item => item.id));
  return [...previous.filter(item => !ids.has(item.id)), ...incoming].slice(-MESSAGE_LIMIT);
}

export function applyDelta(snapshot: WorkspaceSnapshot, delta: WorkspaceDelta): WorkspaceSnapshot {
  return {
    ...snapshot,
    inviteCode: delta.inviteCode ?? snapshot.inviteCode,
    participants: mergeCollection(snapshot.participants, delta.participants),
    rooms: mergeCollection(snapshot.rooms, delta.rooms),
    tasks: mergeCollection(snapshot.tasks, delta.tasks),
    meetings: mergeCollection(snapshot.meetings, delta.meetings),
    messages: mergeMessages(snapshot.messages, incomingMessages(delta)),
    triggers: delta.triggers
      ? [...delta.triggers.map(item => ({ ...item, payload: null })), ...snapshot.triggers].slice(0, TRIGGER_LIMIT)
      : snapshot.triggers,
  };
}
