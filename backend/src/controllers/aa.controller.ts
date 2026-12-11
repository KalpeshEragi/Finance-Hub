import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { HTTP_STATUS } from '../config/constants';
import * as aa from '../services/aa.service';

export async function createConsent(req: Request, res: Response, next: NextFunction) {
    try {
        const data = await aa.createConsent(req.user!.userId, req.body?.mobile);
        res.status(HTTP_STATUS.CREATED).json({ success: true, data });
    } catch (error) {
        next(error);
    }
}

export async function getConsent(req: Request, res: Response, next: NextFunction) {
    try {
        const data = await aa.getConsent(req.user!.userId, String(req.params['id']));
        res.status(HTTP_STATUS.OK).json({ success: true, data });
    } catch (error) {
        next(error);
    }
}

export async function getEmi(req: Request, res: Response, next: NextFunction) {
    try {
        const data = await aa.getEmi(req.user!.userId, String(req.params['id']));
        res.status(HTTP_STATUS.OK).json({ success: true, data });
    } catch (error) {
        next(error);
    }
}

export async function confirmLoan(req: Request, res: Response, next: NextFunction) {
    try {
        const { loan, created } = await aa.confirmLoan(req.user!.userId, String(req.params['id']), req.body ?? {});
        res.status(created ? HTTP_STATUS.CREATED : HTTP_STATUS.OK).json({ success: true, data: { loan } });
    } catch (error) {
        next(error);
    }
}

export async function loadSample(req: Request, res: Response, next: NextFunction) {
    try {
        const data = await aa.loadSample(req.user!.userId);
        res.status(HTTP_STATUS.CREATED).json({ success: true, data });
    } catch (error) {
        next(error);
    }
}

/** Constant-time compare via fixed-length hashes (no length leak). */
export function secretMatches(given: string, expected: string): boolean {
    const a = createHash('sha256').update(given).digest();
    const b = createHash('sha256').update(expected).digest();
    return timingSafeEqual(a, b);
}

/**
 * Public Setu notification endpoint. Wrong/missing secret -> 404 (hide route).
 * Reply 200 at once; Setu has no retries, so work happens after the reply.
 */
export function webhook(req: Request, res: Response): void {
    const expected = process.env.SETU_WEBHOOK_SECRET;
    if (!expected || !secretMatches(String(req.params['secret'] ?? ''), expected)) {
        res.status(HTTP_STATUS.NOT_FOUND).json({ success: false, message: 'Not found' });
        return;
    }
    res.status(HTTP_STATUS.OK).json({ success: true });
    aa.handleWebhook(req.body).catch((err) => console.error('AA webhook processing failed', (err as Error).message));
}
