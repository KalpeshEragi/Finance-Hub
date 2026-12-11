/**
 * Setu session data -> our Transaction rows.
 * Pure mapper + idempotent upsert keyed by (userId, externalId) (D5).
 */

import { Types } from 'mongoose';
import Transaction from '../models/transaction.model';
import type { TransactionSource } from '../types/transaction.types';
import type { SessionResponse, SetuTransaction } from './setu/setu.types';

export const IMPORT_CATEGORY = 'Uncategorized';

export interface MappedTransaction {
    userId: Types.ObjectId;
    amount: number;
    type: 'income' | 'expense';
    category: string;
    description: string;
    date: Date;
    source: TransactionSource;
    externalId: string;
}

/** All raw transactions in a session, across FIPs and accounts. */
export function extractTransactions(session: SessionResponse): SetuTransaction[] {
    return (session.fips ?? []).flatMap((fip) =>
        (fip.accounts ?? []).flatMap((acc) => acc.data?.account?.transactions?.transaction ?? []),
    );
}

/** Map one Setu txn; null if it is unusable (never guess missing data). */
export function mapTransaction(
    txn: SetuTransaction,
    userId: string,
    source: TransactionSource = 'setu',
): MappedTransaction | null {
    const amount = typeof txn.amount === 'number' ? txn.amount : Number.parseFloat(String(txn.amount));
    const date = new Date(txn.transactionTimestamp);
    if (!txn.txnId || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(date.getTime())) return null;
    if (txn.type !== 'DEBIT' && txn.type !== 'CREDIT') return null;
    return {
        userId: new Types.ObjectId(userId),
        amount: Math.round(amount * 100) / 100,
        type: txn.type === 'DEBIT' ? 'expense' : 'income',
        category: IMPORT_CATEGORY,
        description: (txn.narration ?? '').trim().slice(0, 500),
        date,
        source,
        externalId: String(txn.txnId),
    };
}

export function mapTransactions(
    txns: SetuTransaction[],
    userId: string,
    source: TransactionSource = 'setu',
): { rows: MappedTransaction[]; skipped: number } {
    const rows: MappedTransaction[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    for (const t of txns) {
        const row = mapTransaction(t, userId, source);
        if (!row || seen.has(row.externalId)) {
            skipped++;
            continue;
        }
        seen.add(row.externalId);
        rows.push(row);
    }
    return { rows, skipped };
}

/** Insert new rows only; existing (userId, externalId) are left untouched. */
export async function upsertTransactions(rows: MappedTransaction[]): Promise<{ inserted: number }> {
    if (rows.length === 0) return { inserted: 0 };
    const res = await Transaction.bulkWrite(
        rows.map((row) => ({
            updateOne: {
                filter: { userId: row.userId, externalId: row.externalId },
                update: { $setOnInsert: row },
                upsert: true,
            },
        })),
        { ordered: false },
    );
    return { inserted: res.upsertedCount };
}

export async function importSession(
    userId: string,
    session: SessionResponse,
): Promise<{ inserted: number; total: number; skipped: number; txns: SetuTransaction[] }> {
    const txns = extractTransactions(session);
    const { rows, skipped } = mapTransactions(txns, userId);
    const { inserted } = await upsertTransactions(rows);
    return { inserted, total: rows.length, skipped, txns };
}
