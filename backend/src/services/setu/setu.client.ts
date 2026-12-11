/**
 * Setu AA client. Only the backend talks to Setu (D3).
 * - Token cached in memory (D6); refreshed on expiry or once on 401.
 * - `fetch` is injectable for tests.
 */

import type {
    ConsentResponse,
    CreateConsentInput,
    CreateSessionInput,
    SessionResponse,
    SetuConfig,
} from './setu.types';

type FetchFn = typeof fetch;

/** Refresh this long before the token's stated expiry. */
const EXPIRY_MARGIN_MS = 60_000;
/** Used when login response gives no expiry. */
const DEFAULT_TOKEN_TTL_MS = 25 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

export class SetuError extends Error {
    constructor(
        message: string,
        readonly status: number,
        /** Parsed error body from Setu; never contains our secrets. */
        readonly body?: unknown,
    ) {
        super(message);
        this.name = 'SetuError';
    }
}

export class SetuClient {
    private token: string | null = null;
    private tokenExpiresAt = 0;
    private loginInFlight: Promise<string> | null = null;

    constructor(
        private readonly config: SetuConfig,
        private readonly fetchFn: FetchFn = fetch,
        private readonly now: () => number = Date.now,
    ) {}

    async createConsent(input: CreateConsentInput): Promise<ConsentResponse> {
        if (!/^\d{10}$/.test(input.mobile)) {
            throw new SetuError('mobile must be 10 digits', 400);
        }
        const months = input.durationMonths ?? 12;
        return this.request<ConsentResponse>('POST', '/v2/consents', {
            consentDuration: { unit: 'MONTH', value: String(months) },
            vua: `${input.mobile}@setu`,
            dataRange: input.dataRange,
            redirectUrl: input.redirectUrl,
        });
    }

    getConsent(consentId: string): Promise<ConsentResponse> {
        return this.request<ConsentResponse>('GET', `/v2/consents/${encodeURIComponent(consentId)}`);
    }

    createSession(input: CreateSessionInput): Promise<SessionResponse> {
        return this.request<SessionResponse>('POST', '/v2/sessions', {
            consentId: input.consentId,
            dataRange: input.dataRange,
            format: 'json',
        });
    }

    getSession(sessionId: string): Promise<SessionResponse> {
        return this.request<SessionResponse>('GET', `/v2/sessions/${encodeURIComponent(sessionId)}`);
    }

    // -------------------------------------------------------------------------

    private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
        let res = await this.send(method, path, body, await this.getToken());
        if (res.status === 401) {
            // Token may be revoked early: log in again, retry once.
            this.token = null;
            res = await this.send(method, path, body, await this.getToken());
        }
        const parsed = await readJson(res);
        if (!res.ok) {
            throw new SetuError(`Setu ${method} ${path} failed: ${res.status}`, res.status, parsed);
        }
        return parsed as T;
    }

    private send(method: string, path: string, body: unknown, token: string): Promise<Response> {
        return this.fetchFn(`${this.config.baseUrl}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                'x-product-instance-id': this.config.productInstanceId,
                'Content-Type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    }

    private async getToken(): Promise<string> {
        if (this.token && this.now() < this.tokenExpiresAt) return this.token;
        // Share one login between concurrent callers.
        this.loginInFlight ??= this.login().finally(() => {
            this.loginInFlight = null;
        });
        return this.loginInFlight;
    }

    private async login(): Promise<string> {
        const res = await this.fetchFn(this.config.authUrl, {
            method: 'POST',
            headers: { client: 'bridge', 'Content-Type': 'application/json' },
            body: JSON.stringify({
                clientID: this.config.clientId,
                secret: this.config.clientSecret,
                grant_type: 'client_credentials',
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const parsed = (await readJson(res)) as { access_token?: string; expiresIn?: number } | null;
        if (!res.ok || !parsed?.access_token) {
            // Don't attach body: keep auth details out of logs.
            throw new SetuError(`Setu login failed: ${res.status}`, res.status);
        }
        this.token = parsed.access_token;
        this.tokenExpiresAt = this.now() + tokenTtlMs(parsed.access_token, parsed.expiresIn, this.now()) - EXPIRY_MARGIN_MS;
        return this.token;
    }
}

async function readJson(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return { raw: text.slice(0, 500) };
    }
}

/** TTL from `expiresIn` (seconds), else JWT `exp`, else default. */
function tokenTtlMs(token: string, expiresIn: number | undefined, nowMs: number): number {
    if (typeof expiresIn === 'number' && expiresIn > 0) return expiresIn * 1000;
    const payload = token.split('.')[1];
    if (payload) {
        try {
            const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: number };
            if (typeof exp === 'number') return Math.max(exp * 1000 - nowMs, 0);
        } catch {
            /* not a JWT */
        }
    }
    return DEFAULT_TOKEN_TTL_MS;
}

const DEFAULT_AUTH_URL = 'https://orgservice-prod.setu.co/v1/users/login';

let defaultClient: SetuClient | null = null;

/** Lazy singleton from env, so the app still boots without Setu vars. */
export function getSetuClient(): SetuClient {
    if (defaultClient) return defaultClient;
    const required = ['SETU_BASE_URL', 'SETU_CLIENT_ID', 'SETU_CLIENT_SECRET', 'SETU_PRODUCT_INSTANCE_ID'] as const;
    const missing = required.filter((k) => !process.env[k]);
    if (missing.length) throw new Error(`Missing Setu env vars: ${missing.join(', ')}`);
    defaultClient = new SetuClient({
        baseUrl: process.env.SETU_BASE_URL!.replace(/\/+$/, ''),
        authUrl: process.env.SETU_AUTH_URL || DEFAULT_AUTH_URL,
        clientId: process.env.SETU_CLIENT_ID!,
        clientSecret: process.env.SETU_CLIENT_SECRET!,
        productInstanceId: process.env.SETU_PRODUCT_INSTANCE_ID!,
    });
    return defaultClient;
}
