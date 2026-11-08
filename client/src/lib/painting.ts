// The live connection to the Park easel (Socket.io namespace /paint). The server runs the
// round and checks every stroke and vote; this only shows what it sends back.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PaintClientEvents, PaintGalleryDTO, PaintResult, PaintRulesDTO, PaintServerEvents, PaintStateDTO } from '@kk/shared';
import { io, type Socket } from 'socket.io-client';
import { queryKeys } from '../api/hooks.ts';
import type { ChatStatus } from './chat.ts';

type PaintSocket = Socket<PaintServerEvents, PaintClientEvents>;
type NoArgEvent = 'paint:join' | 'paint:leave' | 'paint:start' | 'paint:undo' | 'paint:clear' | 'paint:done';

export interface PaintStudio {
  status: ChatStatus;
  rules: PaintRulesDTO | null;
  state: PaintStateDTO | null;
  gallery: PaintGalleryDTO | null;
  /** Resolves to null when it worked, or the reason it didn't. */
  act: (event: NoArgEvent) => Promise<string | null>;
  stroke: (stroke: { c: number; s: number; p: number[] }) => Promise<string | null>;
  vote: (entryId: string) => Promise<string | null>;
}

const send = async (run: () => Promise<PaintResult>) => {
  try {
    const result = await run();
    return result.ok ? null : result.message;
  } catch {
    return 'The easel did not hear that. Try again.';
  }
};

export function usePaintStudio(enabled: boolean): PaintStudio {
  const socketRef = useRef<PaintSocket | null>(null);
  const qc = useQueryClient();
  const [status, setStatus] = useState<ChatStatus>('connecting');
  const [rules, setRules] = useState<PaintRulesDTO | null>(null);
  const [state, setState] = useState<PaintStateDTO | null>(null);
  const [gallery, setGallery] = useState<PaintGalleryDTO | null>(null);

  useEffect(() => {
    if (!enabled) return;
    // Shares one connection with the lobby chat (same server, another namespace).
    const socket: PaintSocket = io('/paint', { withCredentials: true });
    socketRef.current = socket;
    let paidRound: string | null = null;
    socket.on('connect', () => setStatus('live'));
    socket.on('disconnect', () => setStatus(socket.active ? 'connecting' : 'offline'));
    socket.on('connect_error', () => setStatus(socket.active ? 'connecting' : 'offline'));
    socket.on('paint:rules', setRules);
    socket.on('paint:gallery', setGallery);
    socket.on('paint:state', (s) => {
      setState(s);
      // Coins came in: refresh the balance in the top bar.
      if (s.myReward && s.roundId && s.roundId !== paidRound) {
        paidRound = s.roundId;
        void qc.invalidateQueries({ queryKey: queryKeys.me });
      }
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, qc]);

  const live = () => {
    const socket = socketRef.current;
    return socket?.connected ? socket.timeout(5_000) : null;
  };
  const offline = 'The easel is not connected right now.';

  const act = useCallback(async (event: NoArgEvent) => {
    const s = live();
    return s ? send(() => s.emitWithAck(event)) : offline;
  }, []);
  const stroke = useCallback(async (st: { c: number; s: number; p: number[] }) => {
    const s = live();
    return s ? send(() => s.emitWithAck('paint:stroke', st)) : offline;
  }, []);
  const vote = useCallback(async (entryId: string) => {
    const s = live();
    return s ? send(() => s.emitWithAck('paint:vote', entryId)) : offline;
  }, []);

  return { status, rules, state, gallery, act, stroke, vote };
}
