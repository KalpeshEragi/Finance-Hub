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
