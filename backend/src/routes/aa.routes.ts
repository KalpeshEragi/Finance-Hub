import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { confirmLoan, createConsent, getConsent, getEmi, loadSample, webhook } from '../controllers/aa.controller';

const router = Router();

// Public: Setu calls this. Secret in path; body never trusted (D11).
router.post('/webhook/:secret', webhook);
// Setu docs don't say if a path is appended to the callback URL; accept one.
router.post('/webhook/:secret/*rest', webhook);

router.post('/consents', authenticate, createConsent);
router.get('/consents/:id', authenticate, getConsent);
router.get('/consents/:id/emi', authenticate, getEmi);
router.post('/consents/:id/confirm-loan', authenticate, confirmLoan);
router.post('/sample', authenticate, loadSample);

export default router;
