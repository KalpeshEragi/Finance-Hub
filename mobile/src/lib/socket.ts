import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

import { API_URL } from './config';
import { getToken } from './token-storage';

type Handlers = {
    /** Fires on first connect and on every reconnect: reload state then (D15). */
    onConnect?: () => void;
    events?: Record<string, (payload: any) => void>;
};

/** Live events from the backend for the signed-in user (JWT on handshake, D14). */
export function useUserSocket(enabled: boolean, handlers: Handlers): void {
    const ref = useRef(handlers);
    ref.current = handlers;

    useEffect(() => {
        if (!enabled) return;
        let closed = false;
        let socket: ReturnType<typeof io> | null = null;
        (async () => {
            const token = await getToken();
            if (closed || !token) return;
            socket = io(API_URL, { auth: { token }, transports: ['websocket'] });
            socket.on('connect', () => ref.current.onConnect?.());
            for (const name of Object.keys(ref.current.events ?? {})) {
                socket.on(name, (p) => ref.current.events?.[name]?.(p));
            }
        })();
        return () => {
            closed = true;
            socket?.disconnect();
        };
    }, [enabled]);
}
