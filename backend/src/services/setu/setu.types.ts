/**
 * Setu AA (Bridge, v2) request/response types. Only the fields we use.
 */

export type ConsentStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'REVOKED' | 'PAUSED' | 'EXPIRED';

export type SessionStatus = 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'PARTIAL' | 'EXPIRED' | 'FAILED';

export interface DataRange {
    /** ISO date-time */
    from: string;
    /** ISO date-time */
    to: string;
}

export interface CreateConsentInput {
    /** 10-digit mobile; becomes `<mobile>@setu` in sandbox */
    mobile: string;
    dataRange: DataRange;
    redirectUrl: string;
    /** Consent validity in months (default 12) */
    durationMonths?: number;
}

export interface ConsentResponse {
    id: string;
    status: ConsentStatus;
    /** Approval URL (only on create) */
    url?: string;
    detail?: { dataRange?: DataRange; [key: string]: unknown };
    [key: string]: unknown;
}

export interface CreateSessionInput {
    consentId: string;
    dataRange: DataRange;
}

export interface SetuTransaction {
    txnId: string;
    amount: string | number;
    type: 'CREDIT' | 'DEBIT';
    narration?: string;
    transactionTimestamp: string;
    [key: string]: unknown;
}

export interface SessionAccount {
    linkRefNumber?: string;
    maskedAccNumber?: string;
    status?: string;
    data?: {
        account?: {
            transactions?: { transaction?: SetuTransaction[] };
            [key: string]: unknown;
        };
    };
}

export interface SessionResponse {
    id: string;
    status: SessionStatus;
    consentId?: string;
    fips?: Array<{ fipID?: string; accounts?: SessionAccount[] }>;
    [key: string]: unknown;
}

export interface SetuConfig {
    baseUrl: string;
    authUrl: string;
    clientId: string;
    clientSecret: string;
    productInstanceId: string;
}
