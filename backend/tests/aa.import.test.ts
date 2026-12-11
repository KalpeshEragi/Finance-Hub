import { Types } from 'mongoose';
import { connectTestDb, clearTestDb, closeTestDb } from './helpers/db';
import Transaction from '../src/models/transaction.model';
import AaConsent from '../src/models/aaConsent.model';
import {
    extractTransactions,
    importSession,
    mapTransaction,
    mapTransactions,
} from '../src/services/aa-import.service';
import { defaultSessionReady } from '../src/services/aa.service';
import type { SessionResponse, SetuTransaction } from '../src/services/setu/setu.types';

const userId = new Types.ObjectId().toString();

const txn = (over: Partial<SetuTransaction> = {}): SetuTransaction => ({
    txnId: 'T1',
    amount: '44186.00',
    type: 'DEBIT',
    narration: 'NACH DR HDFC HOME LOAN EMI',
    transactionTimestamp: '2021-03-05T10:00:00+05:30',
    ...over,
});

const session = (txns: SetuTransaction[][]): SessionResponse => ({
    id: 's-1',
    status: 'COMPLETED',
    fips: [{ fipID: 'setu-fip', accounts: txns.map((t) => ({ data: { account: { transactions: { transaction: t } } } })) }],
});

describe('mapper', () => {
    it('maps DEBIT to expense with spec fields', () => {
        expect(mapTransaction(txn(), userId)).toMatchObject({
            amount: 44186,
            type: 'expense',
            category: 'Uncategorized',
            description: 'NACH DR HDFC HOME LOAN EMI',
            date: new Date('2021-03-05T04:30:00Z'),
            source: 'setu',
            externalId: 'T1',
        });
    });

    it('maps CREDIT to income and accepts numeric amounts', () => {
        expect(mapTransaction(txn({ type: 'CREDIT', amount: 1000.555 }), userId)).toMatchObject({ type: 'income', amount: 1000.56 });
    });

    it.each([
        ['no txnId', { txnId: '' }],
        ['bad amount', { amount: 'abc' }],
        ['zero amount', { amount: '0' }],
        ['bad date', { transactionTimestamp: 'nope' }],
        ['unknown type', { type: 'OTHER' as 'DEBIT' }],
    ])('skips %s', (_name, over) => {
        expect(mapTransaction(txn(over), userId)).toBeNull();
    });

    it('drops duplicates within one batch', () => {
        const { rows, skipped } = mapTransactions([txn(), txn(), txn({ txnId: 'T2' })], userId);
        expect(rows.map((r) => r.externalId)).toEqual(['T1', 'T2']);
        expect(skipped).toBe(1);
    });

    it('reads transactions across accounts; tolerates empty shapes', () => {
        expect(extractTransactions(session([[txn()], [txn({ txnId: 'T2' })]]))).toHaveLength(2);
        expect(extractTransactions({ id: 's', status: 'COMPLETED' })).toEqual([]);
        expect(extractTransactions({ id: 's', status: 'COMPLETED', fips: [{ accounts: [{}] }] })).toEqual([]);
    });
});

describe('import', () => {
    beforeAll(() => connectTestDb([Transaction, AaConsent]));
    afterEach(clearTestDb);
    afterAll(closeTestDb);

    it('importing twice gives the same count', async () => {
        const s = session([[txn(), txn({ txnId: 'T2', type: 'CREDIT' })]]);
        const first = await importSession(userId, s);
        const second = await importSession(userId, s);
        expect(first.inserted).toBe(2);
        expect(second.inserted).toBe(0);
        expect(await Transaction.countDocuments({ userId })).toBe(2);
    });

    it('same txnId for different users is kept per user', async () => {
        const other = new Types.ObjectId().toString();
        await importSession(userId, session([[txn()]]));
        await importSession(other, session([[txn()]]));
        expect(await Transaction.countDocuments()).toBe(2);
    });

    it('does not touch manual transactions without externalId', async () => {
        await Transaction.create([
            { userId, amount: 10, type: 'expense', category: 'Groceries', date: new Date() },
            { userId, amount: 20, type: 'expense', category: 'Groceries', date: new Date() },
        ]);
        await importSession(userId, session([[txn()]]));
        expect(await Transaction.countDocuments({ userId })).toBe(3);
    });

    it('DB rejects a duplicate (userId, externalId) insert', async () => {
        const row = { userId, amount: 1, type: 'expense', category: 'x', date: new Date(), externalId: 'X' };
        await Transaction.create(row);
        await expect(Transaction.create(row)).rejects.toMatchObject({ code: 11000 });
    });

    it('default session-ready handler imports and records count', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
        const doc = await AaConsent.create({ userId, consentId: 'c-1', status: 'ACTIVE', dataFrom: new Date(), dataTo: new Date() });
        await defaultSessionReady(doc, session([[txn(), txn({ txnId: 'T2' })]]));
        expect(doc.importedCount).toBe(2);
        expect(await Transaction.countDocuments({ userId, source: 'setu' })).toBe(2);
    });
});
