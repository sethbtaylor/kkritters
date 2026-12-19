// The live connection to the Fashion Show (Socket.io namespace /fashion). The server runs the
// show, checks every outfit and scores every walk; this only shows what it sends back.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FashionClientEvents, FashionOutfit, FashionResult, FashionRulesDTO, FashionServerEvents, FashionStateDTO, RunwayTap } from '@kk/shared';
import { io, type Socket } from 'socket.io-client';
import { queryKeys } from '../api/hooks.ts';
import type { ChatStatus } from './chat.ts';

type FashionSocket = Socket<FashionServerEvents, FashionClientEvents>;
type NoArgEvent = 'fashion:leave' | 'fashion:start' | 'fashion:ready';

export interface FashionLink {
  status: ChatStatus;
  rules: FashionRulesDTO | null;
  state: FashionStateDTO | null;
  /** Each resolves to null when it worked, or the reason it didn't. */
  act: (event: NoArgEvent) => Promise<string | null>;
  join: (petId: string) => Promise<string | null>;
  dress: (outfit: FashionOutfit) => Promise<string | null>;
  walk: (taps: RunwayTap[]) => Promise<string | null>;
}

const send = async (run: () => Promise<FashionResult>) => {
  try {
    const result = await run();
    return result.ok ? null : result.message;
  } catch {
    return 'The show did not hear that. Try again.';
  }
};

export function useFashionShow(): FashionLink {
  const socketRef = useRef<FashionSocket | null>(null);
  const qc = useQueryClient();
  const [status, setStatus] = useState<ChatStatus>('connecting');
  const [rules, setRules] = useState<FashionRulesDTO | null>(null);
  const [state, setState] = useState<FashionStateDTO | null>(null);

  useEffect(() => {
    const socket: FashionSocket = io('/fashion', { withCredentials: true });
    socketRef.current = socket;
    let paidShow: string | null = null;
    socket.on('connect', () => setStatus('live'));
    socket.on('disconnect', () => setStatus(socket.active ? 'connecting' : 'offline'));
    socket.on('connect_error', () => setStatus(socket.active ? 'connecting' : 'offline'));
    socket.on('fashion:rules', setRules);
    socket.on('fashion:state', (s) => {
      setState(s);
      // Coins came in: refresh the balance in the top bar.
      if (s.myReward && s.showId && s.showId !== paidShow) {
        paidShow = s.showId;
        void qc.invalidateQueries({ queryKey: queryKeys.me });
      }
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [qc]);

  const live = () => {
    const socket = socketRef.current;
    return socket?.connected ? socket.timeout(5_000) : null;
  };
  const offline = 'The show is not connected right now.';

  const act = useCallback(async (event: NoArgEvent) => {
    const s = live();
    return s ? send(() => s.emitWithAck(event)) : offline;
  }, []);
  const join = useCallback(async (petId: string) => {
    const s = live();
    return s ? send(() => s.emitWithAck('fashion:join', petId)) : offline;
  }, []);
  const dress = useCallback(async (outfit: FashionOutfit) => {
    const s = live();
    return s ? send(() => s.emitWithAck('fashion:dress', outfit)) : offline;
  }, []);
  const walk = useCallback(async (taps: RunwayTap[]) => {
    const s = live();
    return s ? send(() => s.emitWithAck('fashion:walk', taps)) : offline;
  }, []);

  return { status, rules, state, act, join, dress, walk };
}
