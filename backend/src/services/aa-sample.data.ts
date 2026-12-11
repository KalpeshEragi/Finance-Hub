/**
 * Labelled sample bank data for when sandbox data has no EMI (D19).
 * Every row says "[Sample]" so it is never mistaken for real data.
 * Dates are the last 6 months before `now` (D20: no shifting of real data).
 */

import type { SetuTransaction } from './setu/setu.types';

export const SAMPLE_EMI = 44186;

export function buildSampleTransactions(now = new Date()): SetuTransaction[] {
    const txns: SetuTransaction[] = [];
    const add = (key: string, monthsAgo: number, day: number, type: 'DEBIT' | 'CREDIT', amount: number, narration: string) => {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day, 5, 30));
        txns.push({
            // Keyed by slot, so loading sample twice doesn't duplicate.
            txnId: `sample-${key}-${monthsAgo}`,
            amount: amount.toFixed(2),
            type,
            narration: `[Sample] ${narration}`,
            transactionTimestamp: d.toISOString(),
        });
    };
    for (let m = 6; m >= 1; m--) {
        add('salary', m, 1, 'CREDIT', 185000, 'NEFT CR ACME TECH PVT LTD SALARY');
        add('emi', m, 5, 'DEBIT', SAMPLE_EMI, 'NACH DR HDFC LTD HOME LOAN EMI');
        add('rent-sip', m, 7, 'DEBIT', 10000, 'ACH DR MUTUAL FUND SIP');
        add('grocery', m, 12, 'DEBIT', 3200 + m * 137, 'UPI BIGBASKET GROCERIES');
        add('power', m, 18, 'DEBIT', 1400 + m * 95, 'BILLPAY ELECTRICITY');
        add('food', m, 22, 'DEBIT', 650 + m * 41, 'UPI SWIGGY');
    }
    return txns;
}
