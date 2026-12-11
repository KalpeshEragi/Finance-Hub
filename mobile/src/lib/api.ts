import { API_URL } from './config';
import { getToken } from './token-storage';

/** Error with the backend's message, safe to show the user. */
export class ApiError extends Error {
    constructor(message: string, readonly status: number, readonly code?: string) {
        super(message);
        this.name = 'ApiError';
    }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

let onUnauthorized: (() => void) | null = null;
/** Called when the backend says the token is bad/expired (401). AuthProvider signs out. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
    onUnauthorized = fn;
}

const TIMEOUT_MS = 20_000;

/** Call the backend. Returns the `data` field of `{ success, data }` responses. */
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
    const token = await getToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
        res = await fetch(API_URL + path, {
            method,
            headers: {
                Accept: 'application/json',
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });
    } catch {
        throw new ApiError("Can't reach the server. Check your internet and try again.", 0, 'NETWORK');
    } finally {
        clearTimeout(timer);
    }

    const json = (await res.json().catch(() => null)) as
        | { success?: boolean; data?: T; message?: string; code?: string }
        | null;

    if (!res.ok || json?.success === false) {
        if (res.status === 401 && token) onUnauthorized?.();
        throw new ApiError(json?.message ?? `Something went wrong (${res.status})`, res.status, json?.code);
    }
    return json?.data as T;
}
