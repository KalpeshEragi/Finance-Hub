/**
 * EMI detector (D18). Explainable rule, no ML:
 *   DEBIT, same amount (±2%), every 25–35 days, at least 3 times.
 *   Narration with EMI/LOAN/NACH/ACH raises confidence.
 * The user always confirms the match.
 */

export interface DetectorTxn {
    externalId: string;
    amount: number;
    type: 'income' | 'expense';
    date: Date;
    description?: string;
}

export interface EmiCandidate {
    /** Stable id for confirm-loan. */
    id: string;
    amount: number;
    occurrences: number;
    avgGapDays: number;
    firstDate: Date;
    lastDate: Date;
    /** 0..1 */
    confidence: number;
    reasons: string[];
    sampleNarration: string;
    txnIds: string[];
}

export const EMI_RULE = {
    amountTolerance: 0.02,
    minGapDays: 25,
    maxGapDays: 35,
    minOccurrences: 3,
} as const;

const KEYWORDS = /\b(EMI|LOAN|NACH|ACH)\b/i;
const DAY_MS = 24 * 3600 * 1000;

export function detectEmis(txns: DetectorTxn[], maxCandidates = 3): EmiCandidate[] {
    const debits = txns.filter((t) => t.type === 'expense' && t.amount > 0 && !Number.isNaN(t.date.getTime()));
    return clusterByAmount(debits)
        .map(bestMonthlyChain)
        .filter((chain): chain is DetectorTxn[] => chain !== null)
        .map(toCandidate)
        .sort((a, b) => b.confidence - a.confidence || b.amount - a.amount)
        .slice(0, maxCandidates);
}

/** Groups where every amount is within ±2% of the group's smallest amount. */
function clusterByAmount(debits: DetectorTxn[]): DetectorTxn[][] {
    const sorted = [...debits].sort((a, b) => a.amount - b.amount);
    const clusters: DetectorTxn[][] = [];
    let current: DetectorTxn[] = [];
    let base = 0;
    for (const t of sorted) {
        if (current.length && t.amount <= base * (1 + EMI_RULE.amountTolerance)) {
            current.push(t);
        } else {
            if (current.length) clusters.push(current);
            current = [t];
            base = t.amount;
        }
    }
    if (current.length) clusters.push(current);
    return clusters.filter((c) => c.length >= EMI_RULE.minOccurrences);
}

/** Longest run where each step is 25–35 days after the previous (skips noise between). */
function bestMonthlyChain(cluster: DetectorTxn[]): DetectorTxn[] | null {
    const byDate = [...cluster].sort((a, b) => a.date.getTime() - b.date.getTime());
    const len = byDate.map(() => 1);
    const prev = byDate.map(() => -1);
    for (let i = 0; i < byDate.length; i++) {
        for (let j = 0; j < i; j++) {
            const gap = (byDate[i]!.date.getTime() - byDate[j]!.date.getTime()) / DAY_MS;
            if (gap >= EMI_RULE.minGapDays && gap <= EMI_RULE.maxGapDays && len[j]! + 1 > len[i]!) {
                len[i] = len[j]! + 1;
                prev[i] = j;
            }
        }
    }
    let end = 0;
    for (let i = 1; i < len.length; i++) if (len[i]! > len[end]!) end = i;
    if (len[end]! < EMI_RULE.minOccurrences) return null;
    const chain: DetectorTxn[] = [];
    for (let i = end; i !== -1; i = prev[i]!) chain.unshift(byDate[i]!);
    return chain;
}

function toCandidate(chain: DetectorTxn[]): EmiCandidate {
    const amounts = chain.map((t) => t.amount).sort((a, b) => a - b);
    const amount = amounts[Math.floor(amounts.length / 2)]!; // median
    const first = chain[0]!;
    const last = chain[chain.length - 1]!;
    const avgGapDays = Math.round((last.date.getTime() - first.date.getTime()) / DAY_MS / (chain.length - 1));
    const keywordHits = chain.filter((t) => KEYWORDS.test(t.description ?? '')).length;
    const hasKeyword = keywordHits * 2 >= chain.length;
    const spreadPct = ((amounts[amounts.length - 1]! - amounts[0]!) / amounts[0]!) * 100;

    let confidence = 0.55 + Math.min(chain.length - EMI_RULE.minOccurrences, 3) * 0.05;
    if (hasKeyword) confidence += 0.25;
    if (spreadPct === 0) confidence += 0.05;
    confidence = Math.min(Math.round(confidence * 100) / 100, 0.99);

    const reasons = [
        `Paid ${chain.length} times`,
        `About every ${avgGapDays} days`,
        spreadPct === 0 ? 'Same amount each time' : `Amount varies by ${spreadPct.toFixed(1)}%`,
    ];
    if (hasKeyword) reasons.push('Bank narration mentions EMI/loan/NACH');

    return {
        id: `emi_${Math.round(amount)}_${first.date.toISOString().slice(0, 10)}`,
        amount,
        occurrences: chain.length,
        avgGapDays,
        firstDate: first.date,
        lastDate: last.date,
        confidence,
        reasons,
        sampleNarration: (chain.find((t) => KEYWORDS.test(t.description ?? '')) ?? last).description ?? '',
        txnIds: chain.map((t) => t.externalId),
    };
}

/**
 * Months left to repay `outstanding` at `annualRate`% with `emi`.
 * Null if the EMI doesn't even cover monthly interest.
 * TODO(K1): replace with Kalpesh's amortisation engine.
 */
export function remainingTenureMonths(outstanding: number, annualRate: number, emi: number): number | null {
    const r = annualRate / 12 / 100;
    if (r === 0) return Math.ceil(outstanding / emi);
    if (emi <= outstanding * r) return null;
    return Math.ceil(-Math.log(1 - (r * outstanding) / emi) / Math.log(1 + r));
}
