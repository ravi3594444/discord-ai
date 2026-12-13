import { useCallback, useEffect, useRef, useState } from 'react';
import type { Activity, LiveEvent, Peer } from '@/lib/relay-live-protocol';

type RemoteEvent = Exclude<LiveEvent, { type: 'delta' | 'reset' }>;
type Typist = Peer & { roomId: string };
type Receipt = Typist & { messageId: string };

export function useRoomActivity(send: (event: Activity) => void, roomId: string, visibleMessage?: string) {
  const [peers, setPeers] = useState<Peer[]>([]);
  const [typing, setTyping] = useState<Typist[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const composing = useRef<{ room: string; sentAt: number; timer: ReturnType<typeof setTimeout> } | null>(null);

  const receive = useCallback((event: RemoteEvent | null) => {
    if (!event || event.type === 'ready') {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
      setTyping([]);
      setReceipts([]);
      setPeers(event?.online ?? []);
      return;
    }
    const { id, actorId } = event;
    if (event.type === 'presence') {
      setPeers(current => [...current.filter(peer => peer.id !== id), ...(event.online ? [{ id, actorId }] : [])]);
      if (event.online) return;
      setReceipts(current => current.filter(peer => peer.id !== id));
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
    const acknowledge = () => {
      if (document.hidden) pause();
      else if (visibleMessage && peers.length) send({ type: 'read', roomId, messageId: visibleMessage });
    };
    document.addEventListener('visibilitychange', acknowledge);
    acknowledge();
    return () => document.removeEventListener('visibilitychange', acknowledge);
  }, [send, pause, roomId, visibleMessage, peers]);

  return { receive, onTyping, peers,
    typist: typing.find(item => item.roomId === roomId)?.actorId,
    reader: receipts.find(item => item.roomId === roomId && item.messageId === visibleMessage)?.actorId };
}
