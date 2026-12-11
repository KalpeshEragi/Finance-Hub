import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { createConsent, getConsent, webhook } from '../controllers/aa.controller';

const router = Router();

// Public: Setu calls this. Secret in path; body never trusted (D11).
router.post('/webhook/:secret', webhook);

router.post('/consents', authenticate, createConsent);
router.get('/consents/:id', authenticate, getConsent);

export default router;
