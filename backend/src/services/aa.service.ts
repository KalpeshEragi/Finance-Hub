/**
 * Account Aggregator flow: our side of Setu consents.
 * Controllers and (later) the webhook call into here; only this module
 * decides what a Setu status change means.
 */

import AaConsent, { IAaConsent } from '../models/aaConsent.model';
import { AppError } from '../middleware/error.middleware';
import { HTTP_STATUS } from '../config/constants';
import { getSetuClient, SetuClient, SetuError } from './setu/setu.client';

const DEFAULT_REDIRECT_URL = 'https://financehub.app/setu/done';
/** Statuses after which Setu will not change the consent again. */
const FINAL_CONSENT_STATUSES = new Set(['REJECTED', 'REVOKED', 'EXPIRED']);

export interface ConsentView {
    consentId: string;
    status: string;
    sessionId?: string;
    sessionStatus?: string;
    error?: string;
    updatedAt: Date;
}

export function toConsentView(doc: IAaConsent): ConsentView {
    return {
        consentId: doc.consentId,
        status: doc.status,
        sessionId: doc.sessionId,
        sessionStatus: doc.sessionStatus,
        error: doc.error,
        updatedAt: doc.updatedAt,
    };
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
    return { ...toConsentView(doc), url: created.url };
}

/** Our stored consent, refreshed from Setu unless already final. */
export async function getConsent(
    userId: string,
    consentId: string,
    setu: SetuClient = getSetuClient(),
): Promise<ConsentView> {
    const doc = await AaConsent.findOne({ consentId, userId });
    if (!doc) throw new AppError('Consent not found', HTTP_STATUS.NOT_FOUND, 'CONSENT_NOT_FOUND');
    if (!FINAL_CONSENT_STATUSES.has(doc.status)) {
        try {
            await refreshConsent(doc, setu);
        } catch (err) {
            // Stored status is still useful; the app can retry.
            console.warn('AA consent refresh failed', consentId, (err as Error).message);
        }
    }
    return toConsentView(doc);
}

/** Pull latest consent status from Setu (never trust callers' claims). */
export async function refreshConsent(doc: IAaConsent, setu: SetuClient): Promise<IAaConsent> {
    const remote = await setu.getConsent(doc.consentId);
    doc.status = remote.status;
    doc.lastSyncedAt = new Date();
    if (FINAL_CONSENT_STATUSES.has(remote.status)) doc.error = `Consent ${remote.status.toLowerCase()}`;
    await doc.save();
    return doc;
}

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
