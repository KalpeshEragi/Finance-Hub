import request from 'supertest';
import { Types } from 'mongoose';
import { connectTestDb, clearTestDb, closeTestDb } from './helpers/db';

jest.mock('../src/services/setu/setu.client', () => {
    const actual = jest.requireActual('../src/services/setu/setu.client');
    return { ...actual, getSetuClient: () => ({}) };
});

import app from '../src/app';
import { signToken } from '../src/utils/jwt';
import AaConsent from '../src/models/aaConsent.model';
import Transaction from '../src/models/transaction.model';
import Loan from '../src/models/loan.model';
import { SAMPLE_EMI } from '../src/services/aa-sample.data';

const userId = new Types.ObjectId().toString();
const auth = (id = userId) => `Bearer ${signToken({ userId: id, email: `${id}@test.dev` })}`;

beforeAll(() => connectTestDb([AaConsent, Transaction]));
beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(clearTestDb);
afterAll(closeTestDb);

async function sample() {
    const res = await request(app).post('/aa/sample').set('Authorization', auth());
    expect(res.status).toBe(201);
    return res.body.data;
}

describe('POST /aa/sample', () => {
    it('loads labelled sample data and finds the sample EMI first', async () => {
        const data = await sample();
        expect(data.isSample).toBe(true);
        expect(data.imported).toBe(true);
        expect(data.candidates[0]).toMatchObject({ amount: SAMPLE_EMI, occurrences: 6 });
        const rows = await Transaction.find({ userId });
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => r.source === 'sample' && r.description?.startsWith('[Sample]'))).toBe(true);
    });

    it('loading twice does not duplicate transactions', async () => {
        await sample();
        const count = await Transaction.countDocuments({ userId });
        await sample();
        expect(await Transaction.countDocuments({ userId })).toBe(count);
    });
});

describe('GET /aa/consents/:id/emi', () => {
    it('returns stored candidates', async () => {
        const { consentId } = await sample();
        const res = await request(app).get(`/aa/consents/${consentId}/emi`).set('Authorization', auth());
        expect(res.status).toBe(200);
        expect(res.body.data.candidates[0].amount).toBe(SAMPLE_EMI);
    });

    it("404s for another user's consent", async () => {
        const { consentId } = await sample();
        const res = await request(app).get(`/aa/consents/${consentId}/emi`).set('Authorization', auth(new Types.ObjectId().toString()));
        expect(res.status).toBe(404);
    });
});

describe('POST /aa/consents/:id/confirm-loan', () => {
    it('creates a home loan with detected EMI and computed tenure, once', async () => {
        const { consentId, candidates } = await sample();
        const body = { emiCandidateId: candidates[0].id, outstanding: 5_000_000, annualRate: 8.75 };

        const first = await request(app).post(`/aa/consents/${consentId}/confirm-loan`).set('Authorization', auth()).send(body);
        expect(first.status).toBe(201);
        expect(first.body.data.loan).toMatchObject({
            loanType: 'home',
            emiAmount: SAMPLE_EMI,
            outstandingAmount: 5_000_000,
            interestRate: 8.75,
            tenureMonths: 240,
        });

        const again = await request(app).post(`/aa/consents/${consentId}/confirm-loan`).set('Authorization', auth()).send(body);
        expect(again.status).toBe(200);
        expect(await Loan.countDocuments({ userId })).toBe(1);
    });

    it('double tap at the same time still creates one loan', async () => {
        const { consentId, candidates } = await sample();
        const body = { emiCandidateId: candidates[0].id, outstanding: 5_000_000, annualRate: 8.75 };
        const send = () => request(app).post(`/aa/consents/${consentId}/confirm-loan`).set('Authorization', auth()).send(body);
        const results = await Promise.all([send(), send()]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
        expect(await Loan.countDocuments({ userId })).toBe(1);
    });

    it.each([
        [{ outstanding: 0, annualRate: 8.75 }, 'INVALID_OUTSTANDING'],
        [{ outstanding: 'abc', annualRate: 8.75 }, 'INVALID_OUTSTANDING'],
        [{ outstanding: 5_000_000, annualRate: 0 }, 'INVALID_RATE'],
        [{ outstanding: 5_000_000, annualRate: 45 }, 'INVALID_RATE'],
        [{ outstanding: 9_000_000, annualRate: 8.75 }, 'EMI_TOO_LOW'],
    ])('rejects %p', async (over, code) => {
        const { consentId, candidates } = await sample();
        const res = await request(app)
            .post(`/aa/consents/${consentId}/confirm-loan`)
            .set('Authorization', auth())
            .send({ emiCandidateId: candidates[0].id, ...over });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe(code);
        expect(await Loan.countDocuments()).toBe(0);
    });

    it('rejects an unknown candidate', async () => {
        const { consentId } = await sample();
        const res = await request(app)
            .post(`/aa/consents/${consentId}/confirm-loan`)
            .set('Authorization', auth())
            .send({ emiCandidateId: 'emi_1_2020-01-01', outstanding: 100000, annualRate: 9 });
        expect(res.body.code).toBe('INVALID_EMI');
    });
});
