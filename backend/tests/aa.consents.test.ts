import request from 'supertest';
import { Types } from 'mongoose';
import { connectTestDb, clearTestDb, closeTestDb } from './helpers/db';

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
import { signToken } from '../src/utils/jwt';
import AaConsent from '../src/models/aaConsent.model';
import { stopAllBackupPolls } from '../src/services/aa.service';
import { SetuError } from '../src/services/setu/setu.client';

const userId = new Types.ObjectId().toString();
const otherUserId = new Types.ObjectId().toString();
const auth = (id = userId) => `Bearer ${signToken({ userId: id, email: `${id}@test.dev` })}`;

beforeAll(() => connectTestDb([AaConsent]));
afterEach(async () => {
    stopAllBackupPolls();
    await clearTestDb();
});
afterAll(closeTestDb);

describe('POST /aa/consents', () => {
    it('creates a Setu consent, stores it, returns url', async () => {
        setuMock.createConsent.mockResolvedValue({ id: 'c-1', status: 'PENDING', url: 'https://fiu-uat.setu.co/x' });

        const res = await request(app).post('/aa/consents').set('Authorization', auth()).send({ mobile: '9999999999' });

        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ consentId: 'c-1', status: 'PENDING', url: 'https://fiu-uat.setu.co/x' });
        expect(setuMock.createConsent).toHaveBeenCalledWith(expect.objectContaining({ mobile: '9999999999' }));
        const stored = await AaConsent.findOne({ consentId: 'c-1' });
        expect(stored?.userId.toString()).toBe(userId);
        expect(stored?.status).toBe('PENDING');
    });

    it.each([undefined, '12345', '99999999990', 'abcdefghij', 9999999999])('rejects mobile %p with 400', async (mobile) => {
        const res = await request(app).post('/aa/consents').set('Authorization', auth()).send({ mobile });
        expect(res.status).toBe(400);
        expect(setuMock.createConsent).not.toHaveBeenCalled();
    });

    it('requires a JWT', async () => {
        const res = await request(app).post('/aa/consents').send({ mobile: '9999999999' });
        expect(res.status).toBe(401);
    });

    it('maps Setu failure to 502 without leaking details', async () => {
        setuMock.createConsent.mockRejectedValue(new SetuError('boom', 500, { detail: 'setu-private-detail' }));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const res = await request(app).post('/aa/consents').set('Authorization', auth()).send({ mobile: '9999999999' });
        expect(res.status).toBe(502);
        expect(JSON.stringify(res.body)).not.toContain('setu-private-detail');
        expect(await AaConsent.countDocuments()).toBe(0);
    });
});

describe('GET /aa/consents/:id', () => {
    const seed = (status = 'PENDING', owner = userId) =>
        AaConsent.create({ userId: owner, consentId: 'c-1', status, dataFrom: new Date(), dataTo: new Date() });

    it('refreshes status from Setu and stores it', async () => {
        await seed();
        setuMock.getConsent.mockResolvedValue({ id: 'c-1', status: 'ACTIVE' });
        setuMock.createSession.mockResolvedValue({ id: 's-1', status: 'PENDING' });
        setuMock.getSession.mockResolvedValue({ id: 's-1', status: 'PENDING' });

        const res = await request(app).get('/aa/consents/c-1').set('Authorization', auth());

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ consentId: 'c-1', status: 'ACTIVE', sessionId: 's-1', imported: false });
        expect((await AaConsent.findOne({ consentId: 'c-1' }))?.status).toBe('ACTIVE');
    });

    it('returns stored status if Setu is down', async () => {
        await seed();
        setuMock.getConsent.mockRejectedValue(new SetuError('down', 503));
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        const res = await request(app).get('/aa/consents/c-1').set('Authorization', auth());
        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe('PENDING');
    });

    it('does not call Setu for a final status', async () => {
        await seed('REJECTED');
        const res = await request(app).get('/aa/consents/c-1').set('Authorization', auth());
        expect(res.body.data.status).toBe('REJECTED');
        expect(setuMock.getConsent).not.toHaveBeenCalled();
    });

    it("404s for another user's consent", async () => {
        await seed('PENDING', otherUserId);
        const res = await request(app).get('/aa/consents/c-1').set('Authorization', auth());
        expect(res.status).toBe(404);
        expect(setuMock.getConsent).not.toHaveBeenCalled();
    });
});
