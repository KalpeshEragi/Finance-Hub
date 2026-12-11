import request from 'supertest';
import { Types } from 'mongoose';
import { connectTestDb, clearTestDb, closeTestDb } from './helpers/db';
import { waitFor } from './helpers/wait';

const setuMock = {
    createConsent: jest.fn(),
    getConsent: jest.fn(),
    createSession: jest.fn(),
    getSession: jest.fn(),
};

jest.mock('../src/services/setu/setu.client', () => {
    const actual = jest.requireActual('../src/services/setu/setu.client');
    return { ...actual, getSetuClient: () => setuMock };
});

import app from '../src/app';
import AaConsent from '../src/models/aaConsent.model';
import * as aa from '../src/services/aa.service';
import { secretMatches } from '../src/controllers/aa.controller';

const userId = new Types.ObjectId().toString();
const hook = (body: object, secret = 'test-webhook-secret') =>
    request(app).post(`/aa/webhook/${secret}`).send(body);
const seed = (extra: object = {}) =>
    AaConsent.create({ userId, consentId: 'c-1', status: 'PENDING', dataFrom: new Date(), dataTo: new Date(), ...extra });

const readyHandler = jest.fn(async () => ({ emi: { amount: 44186 } }));

beforeAll(() => connectTestDb([AaConsent]));
beforeEach(() => {
    aa.setSessionReadyHandler(readyHandler);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
    aa.stopAllBackupPolls();
    await clearTestDb();
});
afterAll(closeTestDb);

describe('webhook secret', () => {
    it('404s on wrong secret and does nothing', async () => {
        await seed();
        const res = await hook({ type: 'CONSENT_STATUS_UPDATE', consentId: 'c-1' }, 'wrong');
        expect(res.status).toBe(404);
        await new Promise((r) => setTimeout(r, 50));
        expect(setuMock.getConsent).not.toHaveBeenCalled();
        expect((await AaConsent.findOne({ consentId: 'c-1' }))?.lastWebhookAt).toBeUndefined();
    });

    it('accepts an extra path after the secret', async () => {
        const res = await request(app).post('/aa/webhook/test-webhook-secret/notifications').send({ consentId: 'nope' });
        expect(res.status).toBe(200);
        const bad = await request(app).post('/aa/webhook/wrong/notifications').send({});
        expect(bad.status).toBe(404);
    });

    it('compares secrets correctly', () => {
        expect(secretMatches('abc', 'abc')).toBe(true);
        expect(secretMatches('abd', 'abc')).toBe(false);
        expect(secretMatches('', 'abc')).toBe(false);
    });
});

describe('webhook processing', () => {
    it('replies 200 at once, ignores unknown consents', async () => {
        const res = await hook({ type: 'CONSENT_STATUS_UPDATE', consentId: 'nope' });
        expect(res.status).toBe(200);
        await new Promise((r) => setTimeout(r, 50));
        expect(setuMock.getConsent).not.toHaveBeenCalled();
    });

    it('trusts Setu, not the body', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValue({ id: 'c-1', status: 'PENDING' });
        await hook({ type: 'CONSENT_STATUS_UPDATE', consentId: 'c-1', data: { status: 'ACTIVE' } });
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.lastSyncedAt);
        const doc = await AaConsent.findOne({ consentId: 'c-1' });
        expect(doc?.status).toBe('PENDING');
        expect(setuMock.createSession).not.toHaveBeenCalled();
    });

    it('ACTIVE consent creates the session once, even with duplicate webhooks', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValue({ id: 'c-1', status: 'ACTIVE' });
        setuMock.createSession.mockResolvedValue({ id: 's-1', status: 'PENDING' });
        setuMock.getSession.mockResolvedValue({ id: 's-1', status: 'PENDING' });

        const body = { type: 'CONSENT_STATUS_UPDATE', consentId: 'c-1', data: { status: 'ACTIVE' } };
        await Promise.all([hook(body), hook(body)]);
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.sessionId);
        await hook(body);
        await new Promise((r) => setTimeout(r, 100));

        expect(setuMock.createSession).toHaveBeenCalledTimes(1);
        const doc = await AaConsent.findOne({ consentId: 'c-1' });
        expect(doc).toMatchObject({ status: 'ACTIVE', sessionId: 's-1', sessionStatus: 'PENDING' });
    });

    it('session COMPLETED runs import once and emits aa:data', async () => {
        await seed({ status: 'ACTIVE', sessionId: 's-1', sessionStatus: 'PENDING' });
        setuMock.getSession.mockResolvedValue({ id: 's-1', status: 'COMPLETED', fips: [] });
        const events: aa.AaDataEvent[] = [];
        const onData = (e: aa.AaDataEvent) => events.push(e);
        aa.aaEvents.on('data', onData);

        const body = { type: 'SESSION_STATUS_UPDATE', consentId: 'c-1', dataSessionId: 's-1' };
        await hook(body);
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.importedAt);
        await hook(body);
        await new Promise((r) => setTimeout(r, 100));
        aa.aaEvents.off('data', onData);

        expect(readyHandler).toHaveBeenCalledTimes(1);
        expect(events).toEqual([
            { userId, consentId: 'c-1', status: 'COMPLETED', emi: { amount: 44186 } },
        ]);
    });

    it('REJECTED consent stores an error and stops', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValue({ id: 'c-1', status: 'REJECTED' });
        await hook({ type: 'CONSENT_STATUS_UPDATE', consentId: 'c-1' });
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.error);
        expect((await AaConsent.findOne({ consentId: 'c-1' }))?.error).toBe('Consent rejected');
        expect(aa.isPolling('c-1')).toBe(false);
    });
});

describe('backup poll', () => {
    it('drives the flow to import with no webhook at all', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValueOnce({ id: 'c-1', status: 'PENDING' }).mockResolvedValue({ id: 'c-1', status: 'ACTIVE' });
        setuMock.createSession.mockResolvedValue({ id: 's-1', status: 'PENDING' });
        setuMock.getSession.mockResolvedValueOnce({ id: 's-1', status: 'PENDING' }).mockResolvedValue({ id: 's-1', status: 'COMPLETED' });

        aa.startBackupPoll('c-1', { waitMs: 10, everyMs: 10, maxMs: 2000 });
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.importedAt);

        expect(readyHandler).toHaveBeenCalledTimes(1);
        await waitFor(() => !aa.isPolling('c-1'));
    });

    it('gives up after maxMs', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValue({ id: 'c-1', status: 'PENDING' });
        aa.startBackupPoll('c-1', { waitMs: 10, everyMs: 10, maxMs: 80 });
        await waitFor(() => !aa.isPolling('c-1'), 2000);
        const calls = setuMock.getConsent.mock.calls.length;
        await new Promise((r) => setTimeout(r, 60));
        expect(setuMock.getConsent.mock.calls.length).toBe(calls);
    });

    it('keeps polling when Setu errors', async () => {
        await seed();
        setuMock.getConsent.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ id: 'c-1', status: 'REJECTED' });
        aa.startBackupPoll('c-1', { waitMs: 10, everyMs: 10, maxMs: 2000 });
        await waitFor(async () => (await AaConsent.findOne({ consentId: 'c-1' }))?.status === 'REJECTED');
    });
});
