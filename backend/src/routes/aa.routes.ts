import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { createConsent, getConsent } from '../controllers/aa.controller';

const router = Router();

router.post('/consents', authenticate, createConsent);
router.get('/consents/:id', authenticate, getConsent);

export default router;
