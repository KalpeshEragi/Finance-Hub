import { api } from '@/lib/api';

export type ConsentView = {
    consentId: string;
    status: string;
    sessionStatus?: string;
    imported: boolean;
    isSample: boolean;
    error?: string;
};

export type EmiCandidate = {
    id: string;
    amount: number;
    occurrences: number;
    confidence: number;
    reasons: string[];
    sampleNarration: string;
};

export type Loan = { name: string; emiAmount: number; outstandingAmount: number; interestRate: number; tenureMonths: number };

/** Must match backend SETU_REDIRECT_URL. Setu sends the WebView here after approve/reject. */
export const SETU_REDIRECT_PREFIX = process.env.EXPO_PUBLIC_SETU_REDIRECT_URL ?? 'https://financehub.app/setu/done';

const FINAL_CONSENT = new Set(['REJECTED', 'REVOKED', 'EXPIRED', 'FAILED']);

/** Done (data imported), failed (with a user message), or still waiting. */
export function progressOf(c: ConsentView): { kind: 'done' } | { kind: 'failed'; message: string } | { kind: 'waiting' } {
    if (c.imported) return { kind: 'done' };
    if (FINAL_CONSENT.has(c.status)) return { kind: 'failed', message: `Bank consent ${c.status.toLowerCase()}.` };
    if (c.error) return { kind: 'failed', message: `${c.error}.` };
    return { kind: 'waiting' };
}

export const aaApi = {
    createConsent: (mobile: string) => api<ConsentView & { url: string }>('POST', '/aa/consents', { mobile }),
    getConsent: (id: string) => api<ConsentView>('GET', `/aa/consents/${encodeURIComponent(id)}`),
    getEmi: (id: string) => api<ConsentView & { candidates: EmiCandidate[] }>('GET', `/aa/consents/${encodeURIComponent(id)}/emi`),
    loadSample: () => api<ConsentView & { candidates: EmiCandidate[] }>('POST', '/aa/sample'),
    confirmLoan: (id: string, body: { emiCandidateId: string; outstanding: number; annualRate: number }) =>
        api<{ loan: Loan }>('POST', `/aa/consents/${encodeURIComponent(id)}/confirm-loan`, body),
};
