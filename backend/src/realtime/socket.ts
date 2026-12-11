/**
 * Socket.IO: push AA progress to the app (D13, D14).
 * - JWT required on handshake (`auth.token` or `Authorization: Bearer`).
 * - Each socket joins only `user:<id>`; events go only to that room.
 * - On reconnect the app re-reads `GET /aa/consents/:id` once (D15).
 */

import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { verifyToken, extractTokenFromHeader } from '../utils/jwt';
import { aaEvents, AaConsentEvent, AaDataEvent } from '../services/aa.service';

export const userRoom = (userId: string) => `user:${userId}`;

export function attachSocketServer(httpServer: HttpServer): Server {
    const io = new Server(httpServer, {
        cors: { origin: true, credentials: true },
    });

    io.use((socket, next) => {
        const raw =
            (typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null) ??
            extractTokenFromHeader(socket.handshake.headers.authorization);
        const token = raw?.replace(/^Bearer\s+/i, '') ?? null;
        const result = token ? verifyToken(token) : null;
        if (!result?.valid || !result.payload) return next(new Error('unauthorized'));
        socket.data.userId = result.payload.userId;
        next();
    });

    io.on('connection', (socket) => {
        void socket.join(userRoom(socket.data.userId as string));
    });

    const onConsent = ({ userId, ...payload }: AaConsentEvent) => io.to(userRoom(userId)).emit('aa:consent', payload);
    const onData = ({ userId, ...payload }: AaDataEvent) => io.to(userRoom(userId)).emit('aa:data', payload);
    aaEvents.on('consent', onConsent);
    aaEvents.on('data', onData);
    httpServer.on('close', () => {
        aaEvents.off('consent', onConsent);
        aaEvents.off('data', onData);
    });

    return io;
}
