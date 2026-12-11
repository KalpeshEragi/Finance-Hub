/**
 * Account Aggregator flow: our side of Setu consents.
 *
 * One step function, `syncConsent`, moves a consent forward using only what
 * Setu tells us when we ask (D11). GET, webhook and backup poll all call it,
 * so it must be idempotent: running it twice does no harm.
 *
 *   consent ACTIVE  -> create data session (once)
 *   session ready   -> onSessionReady hook (import + EMI, T5/T6)
 */

import { EventEmitter } from 'events';
import AaConsent, { IAaConsent } from '../models/aaConsent.model';
import { AppError } from '../middleware/error.middleware';
import { HTTP_STATUS } from '../config/constants';
import { getSetuClient, SetuClient, SetuError } from './setu/setu.client';
import type { SessionResponse } from './setu/setu.types';
import { importSession } from './aa-import.service';

const DEFAULT_REDIRECT_URL = 'https://financehub.app/setu/done';
/** Statuses after which Setu will not change the consent again. */
const FINAL_CONSENT_STATUSES = new Set(['REJECTED', 'REVOKED', 'EXPIRED']);
const READY_SESSION_STATUSES = new Set(['COMPLETED', 'PARTIAL']);
const FAILED_SESSION_STATUSES = new Set(['FAILED', 'EXPIRED']);

// -----------------------------------------------------------------------------
// Events (Socket.IO layer subscribes; keeps this module transport-free)
// -----------------------------------------------------------------------------

export interface AaConsentEvent {
    userId: string;
    consentId: string;
    status: string;
}
export interface AaDataEvent {
    userId: string;
    consentId: string;
    status: string;
    emi?: unknown;
    error?: string;
}

export const aaEvents = new EventEmitter();

// -----------------------------------------------------------------------------
// Session-ready hook (T5 import + T6 EMI plug in here)
// -----------------------------------------------------------------------------

export type SessionReadyHandler = (doc: IAaConsent, session: SessionResponse) => Promise<{ emi?: unknown } | void>;

/** Default: import transactions (dedupe by bank txnId). */
export const defaultSessionReady: SessionReadyHandler = async (doc, session) => {
    const { inserted, total } = await importSession(doc.userId.toString(), session);
    doc.importedCount = total;
    console.log(`AA import ${doc.consentId}: ${total} txns, ${inserted} new`);
};

let onSessionReady: SessionReadyHandler = defaultSessionReady;

export function setSessionReadyHandler(handler: SessionReadyHandler): void {
    onSessionReady = handler;
}

// -----------------------------------------------------------------------------
// Views
// -----------------------------------------------------------------------------

export interface ConsentView {
    consentId: string;
    status: string;
    sessionId?: string;
    sessionStatus?: string;
    imported: boolean;
    error?: string;
    updatedAt: Date;
}

export function toConsentView(doc: IAaConsent): ConsentView {
    return {
        consentId: doc.consentId,
        status: doc.status,
        sessionId: doc.sessionId,
        sessionStatus: doc.sessionStatus,
        imported: Boolean(doc.importedAt),
        error: doc.error,
        updatedAt: doc.updatedAt,
    };
}

/** True when nothing more will happen for this consent. */
export function isFlowDone(doc: IAaConsent): boolean {
    return (
        FINAL_CONSENT_STATUSES.has(doc.status) ||
        Boolean(doc.importedAt) ||
        (doc.sessionStatus !== undefined && FAILED_SESSION_STATUSES.has(doc.sessionStatus))
    );
}

/** Data window to request. Sandbox mock data is old, so it's configurable. */
export function dataRange(now = new Date()): { from: Date; to: Date } {
    const fromEnv = process.env.SETU_DATA_FROM;
    const from = fromEnv ? new Date(fromEnv) : new Date(now.getTime() - 365 * 24 * 3600 * 1000);
    if (Number.isNaN(from.getTime())) throw new Error('SETU_DATA_FROM must be an ISO date');
    return { from, to: now };
}

export function isValidMobile(mobile: unknown): mobile is string {
    return typeof mobile === 'string' && /^\d{10}$/.test(mobile);
}

// -----------------------------------------------------------------------------
// API used by controllers
// -----------------------------------------------------------------------------

export async function createConsent(
    userId: string,
    mobile: unknown,
    setu: SetuClient = getSetuClient(),
): Promise<ConsentView & { url: string }> {
    if (!isValidMobile(mobile)) {
        throw new AppError('Enter a 10-digit mobile number', HTTP_STATUS.BAD_REQUEST, 'INVALID_MOBILE');
    }
    const range = dataRange();
    const created = await callSetu(() =>
        setu.createConsent({
            mobile,
            dataRange: { from: range.from.toISOString(), to: range.to.toISOString() },
            redirectUrl: process.env.SETU_REDIRECT_URL || DEFAULT_REDIRECT_URL,
        }),
    );
    if (!created.url) throw new AppError('Bank connection unavailable', HTTP_STATUS.BAD_GATEWAY, 'SETU_NO_URL');

    const doc = await AaConsent.create({
        userId,
        consentId: created.id,
        status: created.status,
        dataFrom: range.from,
        dataTo: range.to,
        lastSyncedAt: new Date(),
    });
    // User needs time for OTP + approval: watch longer than a normal step.
    startBackupPoll(doc.consentId, { maxMs: 5 * 60_000 });
    return { ...toConsentView(doc), url: created.url };
}

/** Our stored consent, moved forward from Setu unless the flow is done. */
export async function getConsent(
    userId: string,
    consentId: string,
    setu: SetuClient = getSetuClient(),
): Promise<ConsentView> {
    const doc = await AaConsent.findOne({ consentId, userId });
    if (!doc) throw new AppError('Consent not found', HTTP_STATUS.NOT_FOUND, 'CONSENT_NOT_FOUND');
    if (isFlowDone(doc)) return toConsentView(doc);
    try {
        return toConsentView(await syncConsent(consentId, setu));
    } catch (err) {
        // Stored status is still useful; the app can retry.
        console.warn('AA sync failed', consentId, (err as Error).message);
        return toConsentView(doc);
    }
}

// -----------------------------------------------------------------------------
// Webhook (hint only: body is used to find the consent, never as truth)
// -----------------------------------------------------------------------------

export async function handleWebhook(body: unknown, setu: SetuClient = getSetuClient()): Promise<void> {
    const consentId = typeof (body as { consentId?: unknown })?.consentId === 'string'
        ? (body as { consentId: string }).consentId
        : null;
    if (!consentId) return;
    const doc = await AaConsent.findOneAndUpdate({ consentId }, { lastWebhookAt: new Date() }, { new: true });
    if (!doc || isFlowDone(doc)) return; // unknown or finished: duplicate/late webhooks are no-ops
    let done = false;
    try {
        done = isFlowDone(await syncConsent(consentId, setu));
    } finally {
        // Next step (e.g. session) may also lose its webhook; also covers Setu errors here.
        if (done) stopBackupPoll(consentId);
        else startBackupPoll(consentId);
    }
}

// -----------------------------------------------------------------------------
// The step function
// -----------------------------------------------------------------------------

/** Per-consent lock: webhook, poll and GET can race; Setu session must be created once. */
const inFlight = new Map<string, Promise<IAaConsent>>();

export function syncConsent(consentId: string, setu: SetuClient = getSetuClient()): Promise<IAaConsent> {
    const running = inFlight.get(consentId);
    if (running) return running;
    const p = doSync(consentId, setu).finally(() => inFlight.delete(consentId));
    inFlight.set(consentId, p);
    return p;
}

async function doSync(consentId: string, setu: SetuClient): Promise<IAaConsent> {
    const doc = await AaConsent.findOne({ consentId });
    if (!doc) throw new AppError('Consent not found', HTTP_STATUS.NOT_FOUND, 'CONSENT_NOT_FOUND');
    if (isFlowDone(doc)) return doc;
    const userId = doc.userId.toString();

    // 1. Consent status
    if (!doc.sessionId) {
        const remote = await setu.getConsent(consentId);
        const changed = remote.status !== doc.status;
        doc.status = remote.status;
        doc.lastSyncedAt = new Date();
        if (FINAL_CONSENT_STATUSES.has(remote.status)) doc.error = `Consent ${remote.status.toLowerCase()}`;
        await doc.save();
        if (changed) aaEvents.emit('consent', { userId, consentId, status: doc.status } satisfies AaConsentEvent);
        if (doc.status !== 'ACTIVE') return doc;

        // 2. Create the data session once
        const session = await setu.createSession({
            consentId,
            dataRange: { from: doc.dataFrom.toISOString(), to: doc.dataTo.toISOString() },
        });
        doc.sessionId = session.id;
        doc.sessionStatus = session.status;
        await doc.save();
        aaEvents.emit('data', { userId, consentId, status: session.status } satisfies AaDataEvent);
    }

    // 3. Session status
    const session = await setu.getSession(doc.sessionId!);
    const changed = session.status !== doc.sessionStatus;
    doc.sessionStatus = session.status;
    doc.lastSyncedAt = new Date();

    if (READY_SESSION_STATUSES.has(session.status)) {
        const result = await onSessionReady(doc, session);
        doc.importedAt = new Date();
        doc.error = undefined;
        await doc.save();
        aaEvents.emit('data', { userId, consentId, status: session.status, emi: result?.emi } satisfies AaDataEvent);
        return doc;
    }
    if (FAILED_SESSION_STATUSES.has(session.status)) doc.error = `Data fetch ${session.status.toLowerCase()}`;
    await doc.save();
    if (changed) {
        aaEvents.emit('data', { userId, consentId, status: session.status, error: doc.error } satisfies AaDataEvent);
    }
    return doc;
}

// -----------------------------------------------------------------------------
// Backup poll (D12): webhook late or lost -> ask Setu ourselves
// -----------------------------------------------------------------------------

export interface PollOptions {
    /** Wait this long for a webhook before polling. */
    waitMs?: number;
    everyMs?: number;
    /** Stop polling after this long from start. */
    maxMs?: number;
    setu?: SetuClient;
}

const pollers = new Map<string, { timer: NodeJS.Timeout; gen: symbol }>();

export function startBackupPoll(consentId: string, opts: PollOptions = {}): void {
    const { waitMs = 15_000, everyMs = 5_000, maxMs = 120_000 } = opts;
    stopBackupPoll(consentId);
    const gen = Symbol(consentId); // a restart makes older chains stop
    const deadline = Date.now() + maxMs;
    const isCurrent = () => pollers.get(consentId)?.gen === gen;

    const tick = async () => {
        if (!isCurrent()) return;
        try {
            const doc = await AaConsent.findOne({ consentId });
            if (!doc || isFlowDone(doc)) return stopIfCurrent();
            // A webhook just handled it: skip this round.
            const recentWebhook = doc.lastWebhookAt && Date.now() - doc.lastWebhookAt.getTime() < everyMs;
            if (!recentWebhook) await syncConsent(consentId, opts.setu ?? getSetuClient());
        } catch (err) {
            console.warn('AA backup poll failed', consentId, (err as Error).message);
        }
        if (!isCurrent()) return;
        if (Date.now() >= deadline) return stopIfCurrent();
        schedule(everyMs);
    };
    const stopIfCurrent = () => {
        if (isCurrent()) pollers.delete(consentId);
    };
    const schedule = (ms: number) => {
        const timer = setTimeout(() => void tick(), ms);
        timer.unref?.();
        pollers.set(consentId, { timer, gen });
    };
    schedule(waitMs);
}

export function stopBackupPoll(consentId: string): void {
    const p = pollers.get(consentId);
    if (p) clearTimeout(p.timer);
    pollers.delete(consentId);
}

export function isPolling(consentId: string): boolean {
    return pollers.has(consentId);
}

export function stopAllBackupPolls(): void {
    for (const id of [...pollers.keys()]) stopBackupPoll(id);
}

// -----------------------------------------------------------------------------

async function callSetu<T>(fn: () => Promise<T>): Promise<T> {
    try {
        return await fn();
    } catch (err) {
        if (err instanceof SetuError) {
            console.error('Setu error', err.status, JSON.stringify(err.body ?? '').slice(0, 300));
            throw new AppError('Bank connection failed. Try again.', HTTP_STATUS.BAD_GATEWAY, 'SETU_ERROR');
        }
        throw err;
    }
}
