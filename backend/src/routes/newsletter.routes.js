import { Router } from 'express';
import {
    deleteNewsletterSubscriber,
    resubscribeNewsletterSubscriber,
    subscribeNewsletter,
    syncNewsletterBackfill,
    unsubscribeNewsletterSubscriber
} from '../controllers/newsletter.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { signupRateLimit } from '../middlewares/rate-limits.js';

const router = Router();

/**
 * Public newsletter subscription endpoint.
 * POST /api/newsletter/subscribe
 */
router.post('/subscribe', signupRateLimit, subscribeNewsletter);

router.post('/sync', requireAuth, requirePermission('marketing:manage'), syncNewsletterBackfill);
router.post('/subscribers/:id/unsubscribe', requireAuth, requirePermission('marketing:manage'), unsubscribeNewsletterSubscriber);
router.post('/subscribers/:id/resubscribe', requireAuth, requirePermission('marketing:manage'), resubscribeNewsletterSubscriber);
router.delete('/subscribers/:id', requireAuth, requirePermission('marketing:manage'), deleteNewsletterSubscriber);

export default router;
