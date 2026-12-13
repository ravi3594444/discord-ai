import { useCallback, useEffect, useRef, useState } from 'react';
import type { Activity, LiveEvent, Peer } from '@/lib/relay-live-protocol';

type RemoteEvent = Exclude<LiveEvent, { type: 'delta' | 'reset' }>;
type Typist = Peer & { roomId: string };
type Receipt = Typist & { messageId: string };
type Stream = Typist & { key: string; turnId: string; replyToMessageId: string; text: string };
const streamIdleMs = 30_000;
const maxPreviews = 12;
const maxPreviewChars = 2000;

export function useRoomActivity(send: (event: Activity) => void, roomId: string, visibleMessage?: string) {
  const [peers, setPeers] = useState<Peer[]>([]);
  const [lastSeen, setLastSeen] = useState<Record<string, number>>({});
  const [typing, setTyping] = useState<Typist[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [streams, setStreams] = useState<Stream[]>([]);
  const streamTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const composing = useRef<{ room: string; sentAt: number; timer: ReturnType<typeof setTimeout> } | null>(null);

  const receive = useCallback((event: RemoteEvent | null) => {
    if (!event || event.type === 'ready') {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
      for (const timer of streamTimers.current.values()) clearTimeout(timer);
      streamTimers.current.clear();
      setStreams([]);
      setTyping([]);
      setReceipts([]);
      setPeers(event?.online ?? []);
      setLastSeen(Object.fromEntries((event?.lastSeen ?? []).map(row => [row.actorId, row.seenAt])));
      return;
    }
    const { id, actorId } = event;
    if (event.type === 'presence') {
      setPeers(current => [...current.filter(peer => peer.id !== id), ...(event.online ? [{ id, actorId }] : [])]);
      if (typeof event.seenAt === 'number' && Number.isFinite(event.seenAt)) {
        const seenAt = event.seenAt;
        setLastSeen(current => ({ ...current, [actorId]: Math.max(current[actorId] ?? 0, seenAt) }));
      }
      if (event.online) return;
      setReceipts(current => current.filter(peer => peer.id !== id));
      setStreams(current => current.filter(stream => stream.id !== id));
    } else if (event.type === 'connector_stream') {
      const key = [event.id, event.roomId, event.turnId, event.replyToMessageId].join(':');
      clearTimeout(streamTimers.current.get(key));
      streamTimers.current.delete(key);
      const remove = () => setStreams(current => current.filter(stream => stream.key !== key));
      if (event.phase !== 'delta') {
        remove();
        return;
      }
      if (streamTimers.current.size >= maxPreviews) {
        const oldest = streamTimers.current.keys().next().value;
        if (oldest !== undefined) {
          clearTimeout(streamTimers.current.get(oldest));
          streamTimers.current.delete(oldest);
          setStreams(current => current.filter(stream => stream.key !== oldest));
        }
      }
      setStreams(current => {
        const previous = current.find(stream => stream.key === key);
        const { roomId, turnId, replyToMessageId } = event;
        const text = ((previous?.text || '') + event.text).slice(0, maxPreviewChars);
        return [...current.filter(stream => stream.key !== key),
          { id, actorId, key, roomId, turnId, replyToMessageId, text }].slice(-maxPreviews);
      });
      streamTimers.current.set(key, setTimeout(() => {
        streamTimers.current.delete(key);
        remove();
      }, streamIdleMs));
      return;
    } else if (event.type === 'read') {
      setReceipts(current => [...current.filter(r => r.id !== id || r.roomId !== event.roomId), event]);
      return;
    }
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const remove = () => setTyping(current => current.filter(peer => peer.id !== id));
    if (event.type === 'typing' && event.state === 'composing') {
      setTyping(current => [...current.filter(peer => peer.id !== id), event]);
      // A sleeping or abruptly disconnected sender may miss its pause frame.
      timers.current.set(id, setTimeout(() => { timers.current.delete(id); remove(); }, 4000));
    } else remove();
  }, []);

  const pause = useCallback(() => {
    const previous = composing.current;
    if (!previous) return;
    clearTimeout(previous.timer);
    composing.current = null;
    send({ type: 'typing', state: 'paused', roomId: previous.room });
  }, [send]);

  const onTyping = useCallback((active: boolean) => {
    if (!active) return pause();
    const previous = composing.current;
    clearTimeout(previous?.timer);
    const now = Date.now();
    const announce = !previous || previous.room !== roomId || now - previous.sentAt > 1000;
    if (announce) send({ type: 'typing', state: 'composing', roomId });
    composing.current = { room: roomId, sentAt: announce ? now : previous.sentAt, timer: setTimeout(pause, 1600) };
  }, [roomId, send, pause]);

  useEffect(() => () => pause(), [pause, roomId]);
  useEffect(() => {
    const activity = timers.current;
    const previews = streamTimers.current;
    return () => {
      for (const timer of activity.values()) clearTimeout(timer);
      for (const timer of previews.values()) clearTimeout(timer);
      activity.clear();
      previews.clear();
    };
  }, []);
  useEffect(() => {
    const acknowledge = () => {
      if (document.hidden) pause();
      else if (visibleMessage && peers.length) send({ type: 'read', roomId, messageId: visibleMessage });
    };
    document.addEventListener('visibilitychange', acknowledge);
    acknowledge();
    return () => document.removeEventListener('visibilitychange', acknowledge);
  }, [send, pause, roomId, visibleMessage, peers]);

  return { receive, onTyping, peers, lastSeen, streams: streams.filter(stream => stream.roomId === roomId),
    typist: typing.find(item => item.roomId === roomId)?.actorId,
    reader: receipts.find(item => item.roomId === roomId && item.messageId === visibleMessage)?.actorId };
}
