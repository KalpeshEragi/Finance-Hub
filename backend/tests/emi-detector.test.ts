import { detectEmis, remainingTenureMonths, DetectorTxn } from '../src/services/emi-detector.service';

let n = 0;
const debit = (amount: number, date: string, description = ''): DetectorTxn => ({
    externalId: `t${n++}`,
    amount,
    type: 'expense',
    date: new Date(date),
    description,
});
const monthly = (amount: number, months: number, description = 'NACH DR HDFC LTD HOME LOAN EMI', day = 5) =>
    Array.from({ length: months }, (_, i) =>
        debit(amount, `2021-${String(i + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T10:00:00Z`, description),
    );

describe('detectEmis', () => {
    it('finds a monthly EMI with high confidence and reasons', () => {
        const [top, ...rest] = detectEmis(monthly(44186, 6));
        expect(rest).toEqual([]);
        expect(top).toMatchObject({ amount: 44186, occurrences: 6, avgGapDays: 30 });
        expect(top!.confidence).toBeGreaterThanOrEqual(0.9);
        expect(top!.reasons).toEqual(expect.arrayContaining(['Paid 6 times', 'Bank narration mentions EMI/loan/NACH']));
        expect(top!.id).toBe('emi_44186_2021-01-05');
    });

    it('needs at least 3 payments', () => {
        expect(detectEmis(monthly(44186, 2))).toEqual([]);
    });

    it('ignores credits', () => {
        const credits = monthly(50000, 6).map((t) => ({ ...t, type: 'income' as const }));
        expect(detectEmis(credits)).toEqual([]);
    });

    it('rejects payments that are not ~monthly', () => {
        const weekly = Array.from({ length: 8 }, (_, i) => debit(500, new Date(Date.UTC(2021, 0, 1 + i * 7)).toISOString()));
        const bimonthly = Array.from({ length: 4 }, (_, i) => debit(9000, new Date(Date.UTC(2021, i * 2, 1)).toISOString()));
        expect(detectEmis([...weekly, ...bimonthly])).toEqual([]);
    });

    it('accepts amounts within ±2%, rejects beyond', () => {
        const within = [debit(10000, '2021-01-05'), debit(10150, '2021-02-05'), debit(10190, '2021-03-05')];
        expect(detectEmis(within)).toHaveLength(1);
        const beyond = [debit(10000, '2021-01-05'), debit(10250, '2021-02-05'), debit(10500, '2021-03-05')];
        expect(detectEmis(beyond)).toEqual([]);
    });

    it('finds the EMI among noise and ranks keyword match first', () => {
        const noise = [
            debit(1250, '2021-01-09', 'UPI SWIGGY'),
            debit(44186, '2021-02-20', 'IMPS TO FRIEND'), // same amount, off-cycle
            debit(3200, '2021-02-11', 'AMAZON'),
            debit(870, '2021-03-02', 'UPI ZOMATO'),
        ];
        const rent = monthly(25000, 6, 'UPI RENT LANDLORD', 1);
        const result = detectEmis([...noise, ...monthly(44186, 5), ...rent]);
        expect(result[0]).toMatchObject({ amount: 44186, occurrences: 5 });
        expect(result[1]).toMatchObject({ amount: 25000 });
        expect(result[1]!.confidence).toBeLessThan(result[0]!.confidence);
    });

    it('handles empty input', () => {
        expect(detectEmis([])).toEqual([]);
    });
});

describe('remainingTenureMonths', () => {
    it('₹50L at 8.75% with ₹44,186 EMI is ~240 months', () => {
        expect(remainingTenureMonths(5_000_000, 8.75, 44186)).toBe(240);
    });

    it('returns null when EMI does not cover interest', () => {
        expect(remainingTenureMonths(5_000_000, 8.75, 30000)).toBeNull();
    });

    it('handles 0% rate', () => {
        expect(remainingTenureMonths(1000, 0, 300)).toBe(4);
    });
});
