import { createServer, Server as HttpServer } from 'http';
import type { AddressInfo } from 'net';
import { Types } from 'mongoose';
import { io as connect, Socket } from 'socket.io-client';
import type { Server } from 'socket.io';
import { attachSocketServer } from '../src/realtime/socket';
import { aaEvents } from '../src/services/aa.service';
import { signToken } from '../src/utils/jwt';

const alice = new Types.ObjectId().toString();
const bob = new Types.ObjectId().toString();
const token = (id: string) => signToken({ userId: id, email: `${id}@test.dev` });

let http: HttpServer;
let io: Server;
let url: string;
const clients: Socket[] = [];

beforeAll((done) => {
    http = createServer();
    io = attachSocketServer(http);
    http.listen(0, () => {
        url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
        done();
    });
});
afterEach(() => clients.splice(0).forEach((c) => c.disconnect()));
afterAll((done) => {
    io.close(() => done());
});

function client(auth: Record<string, string>): Promise<Socket> {
    const c = connect(url, { auth, transports: ['websocket'], reconnection: false });
    clients.push(c);
    return new Promise((resolve, reject) => {
        c.on('connect', () => resolve(c));
        c.on('connect_error', reject);
    });
}

it('rejects missing or bad tokens', async () => {
    await expect(client({})).rejects.toThrow('unauthorized');
    await expect(client({ token: 'nope' })).rejects.toThrow('unauthorized');
});

it('delivers events only to the owner', async () => {
    const a = await client({ token: token(alice) });
    const b = await client({ token: `Bearer ${token(bob)}` });
    const bobGot: unknown[] = [];
    b.on('aa:consent', (e) => bobGot.push(e));
    b.on('aa:data', (e) => bobGot.push(e));

    const got = new Promise((resolve) => a.on('aa:data', resolve));
    const gotConsent = new Promise((resolve) => a.on('aa:consent', resolve));
    aaEvents.emit('consent', { userId: alice, consentId: 'c-1', status: 'ACTIVE' });
    aaEvents.emit('data', { userId: alice, consentId: 'c-1', status: 'COMPLETED', emi: { amount: 1 } });

    await expect(gotConsent).resolves.toEqual({ consentId: 'c-1', status: 'ACTIVE' });
    await expect(got).resolves.toEqual({ consentId: 'c-1', status: 'COMPLETED', emi: { amount: 1 } });
    await new Promise((r) => setTimeout(r, 100));
    expect(bobGot).toEqual([]);
});
